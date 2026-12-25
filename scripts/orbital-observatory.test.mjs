import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ORBITAL_CUPOLA_SPEC,
  ORBITAL_EARTH_FRAGMENT_SHADER,
  ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER,
  computeOrbitalAudioDrive,
  computeOrbitalCameraPose,
  updateOrbitalSillHarmonics,
} from '../app/renderer/cinema-orbital-observatory.js';
import { PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Orbital Observatory Deck enforces ZERO floating HUD rings, wireframes, or reticle clutter', () => {
  const src = read('app/renderer/cinema-orbital-observatory.js');
  const rebuildsSrc = read('app/renderer/cinema-scenes-rebuilds.js');

  assert.doesNotMatch(
    rebuildsSrc,
    /export function buildOrbitalObservatoryScene/,
    'Legacy buildOrbitalObservatoryScene must be deleted from cinema-scenes-rebuilds.js and re-exported from cinema-orbital-observatory.js'
  );
  assert.match(
    rebuildsSrc,
    /export\s*\{[\s\S]*buildOrbitalObservatoryScene[\s\S]*\}\s*from\s*['"]\.\/cinema-orbital-observatory\.js['"]/,
    'cinema-scenes-rebuilds.js must re-export buildOrbitalObservatoryScene from cinema-orbital-observatory.js'
  );

  const codeOnly = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

  // Zero banned visual clutter primitives in the orbital scene
  const banned = [
    /wireframe\s*:\s*true/,
    /TorusGeometry/,
    /RingGeometry/,
    /LineLoop/,
    /LineSegments/,
    /radar/i,
    /reticle/i,
    /holographic/i,
    /SphereGeometry/, // Earth must be analytic ray-sphere (zero faceted polygon limb)
  ];
  for (const re of banned) {
    assert.doesNotMatch(codeOnly, re, `cinema-orbital-observatory.js must never contain banned clutter/faceted geometry: ${re}`);
  }

  // Strictly >= 70% unobstructed viewport center glass and < 7% lower-sill avionics height
  assert.ok(ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio43 >= 0.70, '4:3 unobstructed viewport ratio must be >= 70%');
  assert.ok(ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio329 >= 0.70, '32:9 unobstructed viewport ratio must be >= 70%');
  assert.ok(ORBITAL_CUPOLA_SPEC.avionicsHeightRatio < 0.07, `Lower-sill avionics strip (${ORBITAL_CUPOLA_SPEC.avionicsHeightRatio}) must be strictly < 7% viewport height`);
});

test('Orbital Observatory Deck metadata tracks archived cull tier, ARCHIVE badge, and physicalScaleTier 1', () => {
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const preset = all.find((p) => p.id === 'cin3d-orbital-observatory');
  assert.ok(preset, 'cin3d-orbital-observatory must exist in catalog');
  assert.equal(preset.tier, 'archive');
  assert.equal(preset.engineBadge, 'CLASSIC 2D');
  assert.equal(preset.physicalScaleTier, 1);
  assert.equal(preset.cinemaMode, 'orbital-observatory');
});

test('Orbital Earth & Sill GLSL shaders implement physical optics, airglow, VIIRS cities, GGX glint & zero inverted smoothstep', () => {
  const glsl = ORBITAL_EARTH_FRAGMENT_SHADER;
  const sillGlsl = ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER;

  assert.match(glsl, /precision highp float;/);
  assert.match(glsl, /intersectSphere\(/, 'Earth must use exact analytic ray-sphere intersection for zero faceted limb edges');
  assert.match(glsl, /ggxSpec\(/, 'Oceans must use GGX microfacet specular glint');
  assert.match(glsl, /sampleCloudDeck\(/, 'Must evaluate elevated parallax synoptic cloud deck');
  assert.match(glsl, /intersectSphere\(surfWorld,\s*L,\s*EARTH_CENTER,\s*R_CLOUD\)/, 'Clouds must cast exact geometric offset directional shadows onto surface');
  assert.match(glsl, /sampleCityLights\(/, 'Night hemisphere must render clustered VIIRS metropolitan city lights');
  assert.match(glsl, /greenAirglowCol/, 'Night limb must render 557.7nm green-line mesopause airglow');
  assert.match(glsl, /crimsonFRegionCol/, 'Upper night limb must render 630nm crimson-violet F-region ionospheric glow');
  assert.match(glsl, /evalPinpointStars\(/, 'Deep space must render analytic sub-pixel pinpoint stars');
  assert.match(glsl, /isnan\(color\)/, 'Earth shader must guard HDR output against NaN');
  assert.match(glsl, /isinf\(color\)/, 'Earth shader must guard HDR output against Inf');
  assert.match(sillGlsl, /uBands\[32\]/, 'Lower-sill avionics shader must drive 32-band harmonic waveform');

  // Strict GLSL ES spec check: ZERO inverted smoothstep(hi, lo, x)
  for (const [name, code] of [['Earth', glsl], ['SillAvionics', sillGlsl]]) {
    const matches = [...code.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
    assert.ok(matches.length >= 6, `${name} shader expected smoothstep transitions`);
    for (const m of matches) {
      const lo = Number(m[1]);
      const hi = Number(m[2]);
      assert.ok(lo < hi, `${name} shader contains inverted smoothstep(${lo}, ${hi}, ...) which is undefined in GLSL ES`);
    }
  }
});

test('Demo Tone (energy 0.75) produces unmistakable delta over silent idle across limb, airglow, city/aurora, storm flash & sill', () => {
  const silent = computeOrbitalAudioDrive({
    energy: 0,
    subBass: 0,
    bass: 0,
    mid: 0,
    high: 0,
    incandescence: 0.18,
    spectralFlux: 0,
    lightningFlash: 0,
    idleBlend: 1.0,
  }, 0);

  const demoTone = computeOrbitalAudioDrive({
    energy: 0.75,
    subBass: 0.78,
    bass: 0.74,
    mid: 0.58,
    high: 0.48,
    incandescence: 0.82,
    spectralFlux: 0.55,
    lightningFlash: 0.60,
    idleBlend: 0.0,
  }, 0);

  assert.ok(silent.limbBoost < 0.05, `Silent limbBoost (${silent.limbBoost}) must remain serene`);
  assert.ok(demoTone.limbBoost - silent.limbBoost >= 0.65, 'Demo Tone must strongly lift atmospheric limb luminosity');
  assert.ok(demoTone.airglowBoost - silent.airglowBoost >= 0.65, 'Demo Tone must lift 557.7nm/630nm airglow luminosity');
  assert.ok(demoTone.cityRadianceBoost - silent.cityRadianceBoost >= 0.55, 'Demo Tone must brighten night-side city radiance');
  assert.ok(demoTone.auroraBoost - silent.auroraBoost >= 0.80, 'Demo Tone must lift high-latitude auroral curtains');
  assert.ok(demoTone.stormFlash - silent.stormFlash >= 0.60, 'Spectral Flux onset must trigger night storm lightning glints');
  assert.ok(demoTone.sillActivity - silent.sillActivity >= 0.70, 'Demo Tone must animate lower-sill avionics strip');

  // Verify 32-band sill harmonic waveform also shows clean separation
  const silentBuf = new Float32Array(32).fill(0.09);
  const activeBuf = new Float32Array(32).fill(0.09);
  for (let i = 0; i < 30; i++) {
    updateOrbitalSillHarmonics({
      smoothBuf: silentBuf,
      ballistics: { energy: 0, bass: 0, mid: 0, high: 0, idleBlend: 1.0 },
      dt: 1 / 60,
      simTime: i * 0.05,
    });
    updateOrbitalSillHarmonics({
      smoothBuf: activeBuf,
      ballistics: { energy: 0.75, bass: 0.78, mid: 0.62, high: 0.50, idleBlend: 0.0 },
      dt: 1 / 60,
      simTime: i * 0.05,
    });
  }
  const meanSilent = silentBuf.reduce((a, b) => a + b, 0) / 32;
  const meanActive = activeBuf.reduce((a, b) => a + b, 0) / 32;
  assert.ok(meanActive - meanSilent >= 0.14, `Active sill harmonics (${meanActive.toFixed(3)}) must clearly exceed silent idle (${meanSilent.toFixed(3)})`);
});

test('Pointer drag orbit smoothly rotates Earth & bounded cupola camera with zero geometry clipping', () => {
  const rest = computeOrbitalCameraPose(0, 0, 2.0, 4 / 3);
  const dragRight = computeOrbitalCameraPose(0.85, 0.35, 2.0, 4 / 3);
  const dragLeft = computeOrbitalCameraPose(-0.95, -0.45, 2.0, 32 / 9);
  const extreme = computeOrbitalCameraPose(99, -99, 2.0, 32 / 9);

  assert.ok(dragRight.earthLonOffset - rest.earthLonOffset > 0.5, 'Horizontal pointer drag must orbit Earth longitude smoothly');
  assert.ok(dragRight.earthLatTilt > rest.earthLatTilt, 'Vertical pointer drag must tilt Earth latitude smoothly');
  assert.ok(dragLeft.earthLonOffset < rest.earthLonOffset, 'Leftward drag must orbit in opposite direction');

  // Strict cupola clearance invariant: camera stays >= 4.8m clear of the 5.6m titanium shell even under extreme inputs
  for (const pose of [rest, dragRight, dragLeft, extreme]) {
    assert.ok(Number.isFinite(pose.camX) && Number.isFinite(pose.camY) && Number.isFinite(pose.camZ));
    assert.ok(pose.cupolaClearance >= 4.8, `Camera clearance (${pose.cupolaClearance.toFixed(2)}) must never approach cupola mullions`);
    assert.ok(Math.abs(pose.camX) <= ORBITAL_CUPOLA_SPEC.maxCamOffsetX + 1e-6);
    assert.ok(Math.abs(pose.camY) <= ORBITAL_CUPOLA_SPEC.maxCamOffsetY + 1e-6);
    assert.ok(Math.abs(pose.lookYaw) <= ORBITAL_CUPOLA_SPEC.maxCamLookYawRad + 1e-6);
  }
});
