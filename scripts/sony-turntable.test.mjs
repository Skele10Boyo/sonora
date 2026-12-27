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

test('Sony PS-X75 anti-cheat structural invariants: UV-locked 4096px/1024px vinyl label, PMREM studio reflections, PBR materials, zero detached DOM overlays', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-sony-turntable.js'), 'utf8');

  // Must use dedicated studio softbox PMREMGenerator reflections & MeshPhysicalMaterial
  assert.match(src, /PMREMGenerator/, 'Must generate studio softbox HDR environment via PMREMGenerator');
  assert.match(src, /MeshPhysicalMaterial/, 'Must use MeshPhysicalMaterial for authentic brushed aluminum, vinyl & chrome');

  // Must bake 4096x4096 (1024x1024 software) UV-locked vinyl + center label maps directly onto rotating 3D disc
  assert.match(src, /const SIZE = (?:isSoft \? 1024 : 4096|4096|1024);[\s\S]*?makeCanvasTex\(SIZE,\s*SIZE/, 'Center vinyl label + grooves must be baked at 4096x4096 (1024x1024 software)');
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

test('Sony PS-X75 compressed batching: <= 7 scene draws (6 exact), 10 interactive hit proxies, valid shader patches, and clean dispose', async () => {
  const THREE = await import('three');
  const { buildSonyTurntableScene } = await import('../app/renderer/cinema-sony-turntable.js');

  const prevDocument = globalThis.document;
  const noop = () => {};
  const grad = { addColorStop: noop };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
            fillRect: noop, clearRect: noop, strokeRect: noop, beginPath: noop, closePath: noop,
            moveTo: noop, lineTo: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
            arc: noop, ellipse: noop, fill: noop, stroke: noop, clip: noop, save: noop, restore: noop,
            fillText: noop, drawImage: noop, translate: noop, scale: noop, rotate: noop, rect: noop,
            createLinearGradient: () => grad, createRadialGradient: () => grad,
            measureText: (t) => ({ width: String(t).length * 8 }),
          };
        },
      };
    },
  };

  const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
  const origTexDispose = THREE.Texture.prototype.dispose;
  const origMatDispose = THREE.Material.prototype.dispose;
  const disposedGeos = new Set();
  const disposedTexs = new Set();
  const disposedMats = new Set();
  THREE.BufferGeometry.prototype.dispose = function () { disposedGeos.add(this); return origGeoDispose.call(this); };
  THREE.Texture.prototype.dispose = function () { disposedTexs.add(this); return origTexDispose.call(this); };
  THREE.Material.prototype.dispose = function () { disposedMats.add(this); return origMatDispose.call(this); };

  try {
    const scene = new THREE.Scene();
    const dummyTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const library = {
      envRT: { texture: dummyTex },
      brushedMetal: { normalMap: dummyTex, roughnessMap: dummyTex },
      basalt: { normalMap: dummyTex },
    };

    const ctrl = buildSonyTurntableScene(scene, library, { renderer: null });
    const visibleMeshes = [];
    const interactiveProxies = [];
    const liveGeos = new Set();
    const liveMats = new Set();
    const liveTexs = new Set();

    scene.traverse((obj) => {
      if (!obj.isMesh) return;
      if (obj.visible && obj.material?.visible !== false) visibleMeshes.push(obj);
      else if (obj.userData?.interactKind) interactiveProxies.push(obj);
      if (obj.geometry) liveGeos.add(obj.geometry);
      if (obj.material) {
        liveMats.add(obj.material);
        for (const val of Object.values(obj.material)) {
          if (val?.isTexture) liveTexs.add(val);
        }
        const batchUniforms = obj.material.userData?.batchUniforms;
        if (batchUniforms) {
          for (const u of Object.values(batchUniforms)) {
            if (u?.value?.isTexture) liveTexs.add(u.value);
          }
        }
        if (obj.material.uniforms) {
          for (const u of Object.values(obj.material.uniforms)) {
            if (u?.value?.isTexture) liveTexs.add(u.value);
          }
        }
      }
    });
    liveTexs.delete(dummyTex);

    // Budget: <= 7 scene draws (guarantees <= 16 total draws with 9 shared post draws)
    assert.ok(visibleMeshes.length <= 7, `Expected <= 7 visible scene meshes, got ${visibleMeshes.length}`);
    assert.equal(visibleMeshes.length, 6, 'Expected exactly 6 batched visible scene meshes');
    assert.equal(interactiveProxies.length, 10, 'All 7 buttons + pitch + 2 tonearm hit proxies must remain intact');

    // Verify Three.js MeshPhysicalMaterial onBeforeCompile patches match ShaderLib.physical cleanly
    for (const mat of liveMats) {
      if (mat.isMeshPhysicalMaterial && typeof mat.onBeforeCompile === 'function') {
        const shader = {
          uniforms: {},
          vertexShader: THREE.ShaderLib.physical.vertexShader,
          fragmentShader: THREE.ShaderLib.physical.fragmentShader,
        };
        mat.onBeforeCompile(shader, null);
        const key = mat.customProgramCacheKey();
        assert.ok(shader.vertexShader.includes('vPbrParams = aPbrParams'), `${key}: missing vPbrParams`);
        assert.ok(shader.fragmentShader.includes('roughnessFactor = clamp(vPbrParams.y'), `${key}: missing roughness patch`);
        assert.ok(shader.fragmentShader.includes('metalnessFactor = clamp(vPbrParams.x'), `${key}: missing metalness patch`);
        assert.ok(shader.fragmentShader.includes('irradiance += getIBLIrradiance( geometryNormal ) * vEnvInt'), `${key}: missing env patch`);
        assert.equal((shader.vertexShader.match(/varying vec4 vPbrParams;/g) || []).length, 1);
        assert.equal((shader.fragmentShader.match(/varying vec4 vPbrParams;/g) || []).length, 1);
        for (const [label, code] of [['VS', shader.vertexShader], ['FS', shader.fragmentShader]]) {
          assert.equal((code.match(/\{/g) || []).length, (code.match(/\}/g) || []).length, `${key} ${label} braces mismatch`);
          assert.equal((code.match(/\(/g) || []).length, (code.match(/\)/g) || []).length, `${key} ${label} parens mismatch`);
        }
      }
    }

    const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 100);
    ctrl.update({
      ballistics: { time: 2.5, energy: 0.6, bass: 0.7, mid: 0.5, high: 0.4, fastTransient: 0.3 },
      audioData: { rmsL: 0.5, rmsR: 0.45 },
      camera: cam,
      yaw: 0,
      pitch: 0,
      aspect: 16 / 9,
      dt: 1 / 60,
      stageRig: 0,
      colorTintHex: '#40e0ff',
      colorTintStrength: 0.5,
    });
    const m0 = ctrl.getSceneMetrics();
    assert.equal(m0.drawCalls, 6);

    const mDrag = ctrl.onAction('dragTonearm', 0.75);
    assert.ok(Math.abs(mDrag.trackProgress - 0.75) < 1e-4);
    assert.equal(ctrl.onAction('pressButton', 'speed45').selectedRpm, 45);
    assert.equal(ctrl.onAction('setPitch', 6.5).quartzLock, false);

    ctrl.update({
      ballistics: { time: 2.6, energy: 0.55, bass: 0.6, mid: 0.45, high: 0.35, fastTransient: 0.25 },
      audioData: { rmsL: 0.4, rmsR: 0.4 },
      camera: cam,
      yaw: 0.1,
      pitch: 0.05,
      aspect: 16 / 9,
      dt: 1 / 60,
      stageRig: 1,
      colorTintHex: '#ff9248',
      colorTintStrength: 0,
    });
    const deckMesh = visibleMeshes.find((m) => m.material.customProgramCacheKey?.() === 'sony-deck-pbr-batch-v2');
    assert.ok(deckMesh, 'Expected deckHardware batch mesh');
    assert.ok(deckMesh.material.userData.batchUniforms.uBtnPress3.value < 0, 'Pressed button uniform must animate');
    assert.ok(
      Math.abs(deckMesh.material.userData.batchUniforms.uArmYaw.value - (-ctrl.getSceneMetrics().tonearmAngle)) < 1e-3,
      'uArmYaw must stay synced to tonearm angle',
    );
    assert.ok(deckMesh.material.userData.batchUniforms.uPitchOffsetZ.value < 0, 'Pitch fader offset uniform must animate');

    ctrl.dispose();
    for (const g of liveGeos) assert.ok(disposedGeos.has(g), 'Every live geometry must be disposed');
    for (const m of liveMats) assert.ok(disposedMats.has(m), 'Every live material must be disposed');
    for (const t of liveTexs) assert.ok(disposedTexs.has(t), 'Every live texture must be disposed');
    dummyTex.dispose();
  } finally {
    THREE.BufferGeometry.prototype.dispose = origGeoDispose;
    THREE.Texture.prototype.dispose = origTexDispose;
    THREE.Material.prototype.dispose = origMatDispose;
    globalThis.document = prevDocument;
  }
});
