import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Lightweight headless Canvas/2D context mock for Node unit tests
function installMockDocument() {
  const prevDoc = globalThis.document;
  const makeCtx = () => {
    const grad = { addColorStop() {} };
    return {
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'alphabetic',
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      clip() {},
      stroke() {},
      fill() {},
      save() {},
      restore() {},
      setLineDash() {},
      fillText() {},
      createLinearGradient() { return grad; },
    };
  };
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      return {
        width: 0,
        height: 0,
        getContext() { return makeCtx(); },
      };
    },
  };
  return () => {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  };
}

function makeMockRenderer() {
  return {
    capabilities: { getMaxAnisotropy: () => 8 },
    getRenderTarget: () => null,
    setRenderTarget() {},
    getClearColor: (c) => c.setHex(0x000000),
    setClearColor() {},
    getClearAlpha: () => 1,
    clear() {},
    render() {},
  };
}

function makeMockLibrary() {
  return {
    envRT: { texture: new THREE.Texture() },
  };
}

function countRenderables(scene) {
  let meshes = 0;
  let instanced = 0;
  scene.traverse((obj) => {
    if (obj.isInstancedMesh) instanced += 1;
    else if (obj.isMesh) meshes += 1;
  });
  return { meshes, instanced, total: meshes + instanced };
}

function makeBallistics(time = 2.5) {
  return {
    time,
    energy: 0.55,
    spectralFlux: 0.22,
    dropEnergy: 0.15,
    levelDb: -9.5,
    fundamentalHz: 440,
    idleBlend: 0.0,
    fastTransient: 0.35,
  };
}

test('createCrtTubeAssembly supports fuseGraticuleIntoPhosphor opt-in (2 draws vs 3 draws)', async () => {
  const { createCrtTubeAssembly } = await import('../app/renderer/crt-beam-engine.js');
  const renderer = makeMockRenderer();
  const beamTex = new THREE.Texture();
  const gratTex = new THREE.Texture();

  // Default (false) -> 3 meshes, separate gratMat
  const legacy = createCrtTubeAssembly(renderer, {
    shape: 'circle',
    beamTexture: beamTex,
    graticuleTex: gratTex,
    graticuleIntensity: 0.75,
  });
  assert.equal(legacy.group.children.length, 3, 'Default CRT assembly must keep 3 layers');
  assert.ok(legacy.gratMat, 'Default CRT assembly must expose gratMat');
  legacy.setGraticuleIntensity(0.42);
  assert.equal(legacy.gratMat.uniforms.uIntensity.value, 0.42);
  legacy.dispose();
  legacy.dispose(); // idempotent

  // Fused (true) -> 2 meshes, no separate gratMesh, uniforms on phosphorMat
  const fused = createCrtTubeAssembly(renderer, {
    shape: 'rect',
    beamTexture: beamTex,
    graticuleTex: gratTex,
    graticuleColor: 0xff9a34,
    graticuleIntensity: 0.72,
    fuseGraticuleIntoPhosphor: true,
  });
  assert.equal(fused.group.children.length, 2, 'Fused CRT assembly must render in 2 meshes');
  assert.equal(fused.gratMat, null, 'Fused CRT assembly must skip gratMat creation');
  assert.equal(fused.phosphorMat.uniforms.uGratTex.value, gratTex);
  assert.equal(fused.phosphorMat.uniforms.uGratIntensity.value, 0.72);
  assert.match(fused.phosphorMat.fragmentShader, /edgeLamp = 0\.78 \+ 0\.36 \* smoothstep\(0\.35, 1\.0, r\)/);
  assert.match(fused.phosphorMat.fragmentShader, /vViewOffset \* 0\.010/);
  fused.setGraticuleIntensity(0.55);
  assert.equal(fused.phosphorMat.uniforms.uGratIntensity.value, 0.55);
  fused.dispose();
  fused.dispose(); // idempotent

  beamTex.dispose();
  gratTex.dispose();
});

test('buildBatchedScopeChassis merges static hardware, isolates knob accent part, supports live HDR indicators, and disposes idempotently', async () => {
  const restoreDoc = installMockDocument();
  try {
    const { buildBatchedScopeChassis } = await import('../app/renderer/scope-instrument-shell.js');
    const scene = new THREE.Scene();
    const renderer = makeMockRenderer();

    const shell = buildBatchedScopeChassis(scene, renderer, {
      id: 'unit-test-scope',
      cabinet: { width: 20, height: 7, depth: 2, color: 0xb8ccd8 },
      feet: [{ x: -8, y: -3.9, z: -1, width: 1, height: 0.2, depth: 1 }],
      bezel: { shape: 'circle', innerRadius: 2.0, outerRadius: 2.3, depth: 0.4 },
      rails: [{ x: 0, y: 3.5, z: -0.1, width: 20, height: 0.1, depth: 0.1 }],
      rings: [{ x: 0, y: 0, z: 0.35, radius: 2.2, tube: 0.05 }],
      bncs: [{ x: 3, y: -2, z: 0 }],
      bolts: [{ x: -9, y: 2, z: 0 }],
      toggles: [{ x: -5, y: -2, z: 0 }],
      buttons: [{ x: 4, y: 1, z: 0 }],
      plateWidth: 19,
      plateHeight: 6.5,
      drawFaceplate: (ctx, w, h) => { ctx.fillRect(0, 0, w, h); },
      knobSpec: { capType: 'pointer', capColor: 0xd0d6de },
      knobs: [
        { x: 2, y: 0, z: 0, color: 0x222222 },
        { x: 4, y: 0, z: 0, color: 0x444444 },
      ],
      indicatorSpec: { shape: 'sphere', radius: 0.09 },
      indicators: [
        { x: 6, y: 1, z: 0.03, color: [0.2, 2.5, 1.0] },
      ],
    });

    const counts = countRenderables(scene);
    assert.equal(counts.meshes, 2, 'Expected 2 static/faceplate Mesh objects');
    assert.equal(counts.instanced, 2, 'Expected 2 InstancedMesh objects (knobs + indicators)');
    assert.ok(counts.total <= 4, `Non-CRT shell draws must be <= 4, got ${counts.total}`);

    assert.ok(shell.mergedStaticChassis.geometry.attributes.color, 'Static mesh must have vertex colors');
    assert.ok(shell.mergedStaticChassis.geometry.attributes.aMatPbr, 'Static mesh must have per-part PBR attribute');
    assert.ok(shell.knobsInst.geometry.attributes.aPart, 'Per-instance colored knobs must protect accent part with aPart');
    assert.equal(shell.indicatorsInst.material.toneMapped, false, 'HDR indicators must disable toneMapping');

    // Live indicator update mutates instanceColor in place without errors
    const beforeArr = shell.indicatorsInst.instanceColor.array;
    shell.updateIndicator(0, 2.2, 0.5, 0.1);
    assert.equal(shell.indicatorsInst.instanceColor.array, beforeArr, 'updateIndicator must not reallocate buffer');
    assert.ok(Math.abs(beforeArr[0] - 2.2) < 1e-4 && Math.abs(beforeArr[1] - 0.5) < 1e-4);

    // Track dispose calls on owned resources
    let geoDisposed = 0;
    let matDisposed = 0;
    const origGeoDispose = shell.mergedStaticChassis.geometry.dispose.bind(shell.mergedStaticChassis.geometry);
    shell.mergedStaticChassis.geometry.dispose = () => { geoDisposed += 1; origGeoDispose(); };
    const origMatDispose = shell.mergedStaticChassis.material.dispose.bind(shell.mergedStaticChassis.material);
    shell.mergedStaticChassis.material.dispose = () => { matDisposed += 1; origMatDispose(); };

    shell.dispose();
    shell.dispose(); // idempotent second call
    assert.equal(geoDisposed, 1, 'Static geometry must be disposed exactly once');
    assert.equal(matDisposed, 1, 'Static material must be disposed exactly once');
    assert.equal(countRenderables(scene).total, 0, 'dispose() must remove shell meshes from scene');
  } finally {
    restoreDoc();
  }
});

test('All 5 oscilloscope builders stay <= 6 total scene draws, keep distinct specs, frame cleanly, and dispose idempotently', async () => {
  const restoreDoc = installMockDocument();
  try {
    const scopes = await import('../app/renderer/cinema-scenes-scopes.js');
    const renderer = makeMockRenderer();
    const lib = makeMockLibrary();

    const defs = [
      { name: 'Tek2465B', fn: scopes.buildTek2465BScene, phosphor: 'P31', traceMode: 1, expectedDraws: 6, fullHalfW: 11.2 },
      { name: 'Marantz2130', fn: scopes.buildMarantz2130Scene, phosphor: 'P1', traceMode: 0, expectedDraws: 5, fullHalfW: 12.0 },
      { name: 'McIntoshMPI4', fn: scopes.buildMcIntoshMpi4Scene, phosphor: 'P1', traceMode: 3, expectedDraws: 5, fullHalfW: 12.1 },
      { name: 'Tek545B', fn: scopes.buildTek545BScene, phosphor: 'P7', traceMode: 4, expectedDraws: 6, fullHalfW: 11.8 },
      { name: 'Tek1720', fn: scopes.buildTek1720Scene, phosphor: 'P11', traceMode: 2, expectedDraws: 6, fullHalfW: 12.125 },
    ];

    const seenSignatures = new Set();
    const aspects = [900 / 1200, 1600 / 1200, 3840 / 1440, 5120 / 1440];

    for (const def of defs) {
      const scene = new THREE.Scene();
      const ctrl = def.fn(scene, lib, { renderer, isSoftwareGl: true, hdrFloatSupported: false });
      const counts = countRenderables(scene);
      assert.ok(counts.total <= 6, `${def.name} must have <= 6 scene renderables, got ${counts.total}`);
      assert.equal(counts.total, def.expectedDraws, `${def.name} expected ${def.expectedDraws} scene renderables, got ${counts.total}`);

      const tel = ctrl.getCrtTelemetry();
      assert.equal(tel.phosphor, def.phosphor, `${def.name} phosphor mismatch`);
      assert.equal(tel.traceMode, def.traceMode, `${def.name} traceMode mismatch`);
      const sig = `${tel.phosphor}:${tel.traceMode}:${ctrl.anamorphicTint}:${ctrl.exposure}`;
      assert.equal(seenSignatures.has(sig), false, `${def.name} signature must be unique`);
      seenSignatures.add(sig);

      // Verify framing math across portrait, 4:3, 21:9/32:9@1440p without NaN or clipping
      const camera = new THREE.PerspectiveCamera(ctrl.vFovDeg, 16 / 9, 0.1, 200);
      for (const aspect of aspects) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        ctrl.update({
          ballistics: makeBallistics(2.6),
          camera,
          yaw: 0,
          pitch: 0,
          aspect,
          stageRig: 0,
          audioTextures: { triggered: true },
        });
        assert.ok(Number.isFinite(camera.position.x) && Number.isFinite(camera.position.y) && Number.isFinite(camera.position.z));
        if (aspect >= 3840 / 1440 - 0.01) {
          const halfH = Math.tan((ctrl.vFovDeg * 0.5 * Math.PI) / 180) * camera.position.z;
          const halfW = halfH * aspect;
          assert.ok(halfW >= def.fullHalfW - 0.1, `${def.name} at aspect ${aspect.toFixed(2)} must fit full width ${def.fullHalfW}, got halfW=${halfW.toFixed(2)}`);
        }
      }

      // Idempotent dispose
      ctrl.dispose();
      ctrl.dispose();
      assert.equal(countRenderables(scene).meshes <= 2, true, `${def.name} shell meshes removed after dispose`);
    }

    lib.envRT.texture.dispose();
  } finally {
    restoreDoc();
  }
});
