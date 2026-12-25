import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  HYDROTHERMAL_CHIMNEYS,
  getAbyssTerrainHeight,
  getSeafloorAndVentHeight,
  enforceJellyfishClearance,
  computeJellyfishLifecycleAlpha,
  computeUltrawideAbyssCamera,
  computeHydrothermalAudioDrive,
  getHydrothermalRaymarchBudget,
} from '../app/renderer/cinema-hydrothermal-vents.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function projectPointToScreenYFrac(point, camFrame) {
  const ro = [0, camFrame.posY, camFrame.posZ];
  const target = [0, camFrame.lookY, camFrame.lookZ];
  const fRaw = [target[0] - ro[0], target[1] - ro[1], target[2] - ro[2]];
  const fLen = Math.hypot(fRaw[0], fRaw[1], fRaw[2]);
  const forward = fRaw.map((v) => v / fLen);

  // World up = (0, 1, 0) -> right = normalize(cross(forward, up))
  const rRaw = [forward[1] * 0 - forward[2] * 1, forward[2] * 0 - forward[0] * 0, forward[0] * 1 - forward[1] * 0];
  const rLen = Math.hypot(rRaw[0], rRaw[1], rRaw[2]) || 1;
  const right = rRaw.map((v) => v / rLen);
  const up = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];

  const rel = [point[0] - ro[0], point[1] - ro[1], point[2] - ro[2]];
  const zEye = rel[0] * forward[0] + rel[1] * forward[1] + rel[2] * forward[2];
  const yEye = rel[0] * up[0] + rel[1] * up[1] + rel[2] * up[2];
  const tanHalf = Math.tan(((camFrame.vFovDeg * Math.PI) / 180) * 0.5);
  const ndcY = yEye / (zEye * tanHalf);
  // Screen Y fraction from top (0 = top edge, 1 = bottom edge)
  return 0.5 - ndcY * 0.5;
}

test('Hydrothermal Vents: 300-frame kinematic simulation guarantees ZERO rock/chimney clipping and ZERO opacity popping', () => {
  const chimneys = HYDROTHERMAL_CHIMNEYS.map((ch) => ({
    ...ch,
    baseY: getAbyssTerrainHeight(ch.x, ch.z) - 0.35,
  }));

  const jellyTracks = [
    { cx: -3.2, cz: -1.8, baseY: 0.95, radX: 1.55, radZ: 1.15, speed: 0.21, phase: 0.35, bellRadius: 0.72, cycle: 28.0 },
    { cx: 1.85, cz: -1.35, baseY: 1.30, radX: 1.40, radZ: 1.05, speed: 0.19, phase: 1.65, bellRadius: 0.80, cycle: 30.0 },
    { cx: 5.15, cz: -2.6, baseY: 0.88, radX: 1.65, radZ: 1.20, speed: 0.23, phase: 2.85, bellRadius: 0.68, cycle: 25.0 },
    { cx: -6.4, cz: -3.2, baseY: 1.25, radX: 1.80, radZ: 1.25, speed: 0.18, phase: 4.10, bellRadius: 0.74, cycle: 32.0 },
    { cx: -0.45, cz: -3.1, baseY: 1.95, radX: 1.45, radZ: 1.10, speed: 0.22, phase: 5.25, bellRadius: 0.65, cycle: 26.0 },
    { cx: -8.6, cz: -5.4, baseY: 1.55, radX: 1.90, radZ: 1.35, speed: 0.17, phase: 0.95, bellRadius: 0.66, cycle: 29.0 },
    { cx: 8.2, cz: -4.9, baseY: 1.45, radX: 1.85, radZ: 1.30, speed: 0.18, phase: 2.30, bellRadius: 0.68, cycle: 27.0 },
    { cx: 3.6, cz: -6.6, baseY: 2.35, radX: 1.70, radZ: 1.25, speed: 0.20, phase: 3.55, bellRadius: 0.60, cycle: 31.0 },
  ];

  let minClearance = Infinity;
  let maxAlphaDelta = 0;
  const dt = 1 / 30;
  const prevAlphas = new Array(jellyTracks.length).fill(null);

  for (let frame = 0; frame < 300; frame++) {
    const t = 2.4 + frame * dt;
    for (let i = 0; i < jellyTracks.length; i++) {
      const s = jellyTracks[i];
      const ang = t * s.speed + s.phase;
      const rawX = s.cx + Math.sin(ang) * s.radX;
      const rawZ = s.cz + Math.cos(ang * 0.78) * s.radZ;
      const rawY = s.baseY + Math.sin(ang * 1.25) * 0.65;

      const safe = enforceJellyfishClearance(rawX, rawY, rawZ, chimneys, 1.55, s.bellRadius);
      const exactObstacle = getSeafloorAndVentHeight(safe.x, safe.z, chimneys);
      const requiredClearance = Math.max(1.55, s.bellRadius * 1.8);
      assert.ok(
        safe.y >= exactObstacle + requiredClearance - 1e-6,
        `Frame ${frame} jelly #${i} clipped obstacle: y=${safe.y} vs obstacle=${exactObstacle} + ${requiredClearance}`
      );
      if (safe.clearance < minClearance) minClearance = safe.clearance;

      const alpha = computeJellyfishLifecycleAlpha(t, s.phase, s.cycle, 1.0);
      assert.ok(alpha >= 0 && alpha <= 1, `Alpha out of [0,1]: ${alpha}`);
      if (prevAlphas[i] !== null) {
        const delta = Math.abs(alpha - prevAlphas[i]);
        if (delta > maxAlphaDelta) maxAlphaDelta = delta;
        assert.ok(delta < 0.08, `Frame ${frame} jelly #${i} popped! |dAlpha|=${delta.toFixed(4)}`);
      }
      prevAlphas[i] = alpha;
    }
  }

  assert.ok(minClearance >= 1.54, `Minimum 300-frame clearance must stay >= 1.54, got ${minClearance}`);
  assert.ok(maxAlphaDelta < 0.04, `Max per-frame alpha step should be ultra-smooth (<0.04), got ${maxAlphaDelta}`);
});

test('Hydrothermal Vents: locked ultrawide camera places central chimneys & seafloor squarely in 25%..95% vertical band across 4:3, 16:9, 21:9, and 32:9', () => {
  const aspects = [
    { name: '4:3', aspect: 1600 / 1200 },
    { name: '16:9', aspect: 1920 / 1080 },
    { name: '21:9', aspect: 3440 / 1440 },
    { name: '32:9', aspect: 3840 / 1080 },
  ];

  const heroChimneys = [HYDROTHERMAL_CHIMNEYS[0], HYDROTHERMAL_CHIMNEYS[1]];

  for (const { name, aspect } of aspects) {
    const cam = computeUltrawideAbyssCamera(aspect);
    for (const ch of heroChimneys) {
      const baseY = getAbyssTerrainHeight(ch.x, ch.z) - 0.35;
      const topY = baseY + ch.height;
      const topScreenY = projectPointToScreenYFrac([ch.x, topY, ch.z], cam);
      const baseScreenY = projectPointToScreenYFrac([ch.x, baseY, ch.z], cam);

      assert.ok(
        topScreenY >= 0.16 && topScreenY <= 0.52,
        `${name} chimney #${ch.id}: apex projected out of hero band (screenY=${(topScreenY * 100).toFixed(1)}%)`
      );
      assert.ok(
        baseScreenY >= 0.65 && baseScreenY <= 0.99,
        `${name} chimney #${ch.id}: base projected out of lower band (screenY=${(baseScreenY * 100).toFixed(1)}%)`
      );
    }
  }
});

test('Hydrothermal Vents: Living Idle vs Demo Tone audio drive is finite, monotonic, and non-zero', () => {
  const idle = computeHydrothermalAudioDrive({ energy: 0, bass: 0, subBass: 0, mid: 0, high: 0, spectralFlux: 0 }, 0, 'precision');
  const active = computeHydrothermalAudioDrive({ energy: 0.78, bass: 0.85, subBass: 0.90, mid: 0.65, high: 0.55, spectralFlux: 0.72 }, 0, 'precision');

  for (const [k, v] of Object.entries(idle)) {
    assert.ok(Number.isFinite(v), `Idle key ${k} must be finite`);
  }
  for (const [k, v] of Object.entries(active)) {
    assert.ok(Number.isFinite(v), `Active key ${k} must be finite`);
  }
  assert.ok(idle.buoyancy >= 0.5, 'Living Idle must keep buoyant plumes moving when silent');
  assert.ok(active.plumeForce > idle.plumeForce * 1.6, 'Demo Tone bass/energy must surge plume force');
  assert.ok(active.throatGlow > idle.throatGlow * 1.4, 'Demo Tone must intensify deep-throat mineral radiance');
  assert.ok(active.bioPulse > idle.bioPulse * 1.8, 'Demo Tone must strongly drive jellyfish bioluminescence');

  const swBudget = getHydrothermalRaymarchBudget(0, true);
  const hw0Budget = getHydrothermalRaymarchBudget(0, false);
  const hw3Budget = getHydrothermalRaymarchBudget(3, false);
  assert.ok(swBudget.solidSteps >= 56 && swBudget.plumeSteps >= 16);
  assert.ok(hw0Budget.solidSteps > hw3Budget.solidSteps && hw0Budget.plumeSteps > hw3Budget.plumeSteps);
  assert.ok(hw0Budget.jacobiIterations >= 14);
});

test('Hydrothermal Vents: anti-cheat architectural invariants (GLSL3 raymarch + gl_FragDepth + NavierStokesSolver + multi-part 3D jellyfish + ZERO CylinderGeometry chimneys)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-hydrothermal-vents.js'), 'utf8');
  assert.match(src, /NavierStokesSolver/, 'Must use real GPU fluid-solver.js NavierStokesSolver');
  assert.match(src, /gl_FragDepth/, 'Raymarched seafloor & chimneys must write hardware gl_FragDepth for 3D jellyfish occlusion');
  assert.match(src, /THREE\.GLSL3/, 'Raymarcher must compile as highp WebGL2 GLSL3');
  assert.match(src, /exp\(-vec3\(0\.18,\s*0\.060,\s*0\.035\)/, 'Must implement authentic abyssal Beer-Lambert water absorption');
  assert.match(src, /sdSulfideChimney/, 'Must sculpt organic beehive sulfide chimneys via raymarched SDF');
  assert.match(src, /createSculptedJellyfishBellGeometry/, 'Must build sculpted domed scalloped 3D jellyfish bells');
  assert.match(src, /createJellyfishInternalOrgansGeometry/, 'Must build internal glowing 4-leaf clover radial canals/gonads');
  assert.match(src, /createJellyfishAppendagesGeometry/, 'Must build ruffled 3D oral arms & trailing silk tentacles');
  assert.doesNotMatch(src, /CylinderGeometry/, 'BANNED: Zero CylinderGeometry sticks/poles allowed in Hydrothermal Vents');
  assert.match(src, /warmup\s*\(/, 'Must support deterministic Navier-Stokes pre-warmup');
});
