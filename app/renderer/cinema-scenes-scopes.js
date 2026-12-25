// Sonora Cinema 3D — 5 Replicated Photorealistic Reference CRT Oscilloscopes
//   1. scope-tek-2465b   — Tektronix 2465B (400 MHz Analog Lab Legend · P31 · Dual-Trace + Vector Readout)
//   2. scope-marantz-2130 — Marantz 2130 / 4400 (Golden-Era Hi-Fi Gyro-Touch Scope · P1 · X-Y Lissajous)
//   3. scope-mcintosh-mpi4 — McIntosh MPI-4 (Black-Glass Audiophile Indicator · P1 · Swept Spectrum + Phase)
//   4. scope-tek-545b    — Tektronix 545B (1960s Vacuum-Tube Dual-Phosphor Titan · P7 Blue->Amber Cascade)
//   5. scope-tek-1720    — Tektronix 1720 (Studio Broadcast Vectorscope · P11/P31 · Polar Vectorscope)
//
// Strict Tier 3 Optical / Mechanical Precision: rock-solid bench chassis, 1:1 circular tubes locked
// mathematically from 4:3 to 32:9 @ 5K, instanced PBR hardware (< 50 draw calls), strict .dispose().

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { CinemaCameraRig } from './cinema-camera.js';
import {
  CrtBeamEngine,
  TRACE_MODES,
  createCrtTubeAssembly,
  createGraticuleTexture,
  createInstrumentMetalPBR,
  createFaceplateLegendTexture,
  createSculptedKnobGeometry,
  createCrtBezelGeometry,
  createInstancedParts,
  createScopeStudioLighting,
} from './crt-beam-engine.js';

// Shared dark studio bench environment backdrop (seamless across 4:3 to 32:9 @ 5K)
function addStudioBenchBackdrop(scene, track, tintHex = 0x090b0f) {
  const wallGeo = track(new THREE.PlaneGeometry(72, 34));
  const wallMat = track(new THREE.MeshStandardMaterial({
    color: tintHex,
    roughness: 0.92,
    metalness: 0.06,
    envMapIntensity: 0.16,
  }));
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.set(0, 0, -4.6);
  scene.add(wall);

  // Subtle grounded studio bench surface beneath chassis
  const benchGeo = track(new THREE.PlaneGeometry(72, 22));
  const benchMat = track(new THREE.MeshStandardMaterial({
    color: 0x0b0c10,
    roughness: 0.62,
    metalness: 0.14,
    envMapIntensity: 0.25,
  }));
  const bench = new THREE.Mesh(benchGeo, benchMat);
  bench.rotation.x = -Math.PI * 0.5;
  bench.position.set(0, -4.05, 1.5);
  scene.add(bench);
}

// Reusable BNC bayonet jack geometry (barrel + locking collar + center insulator)
function createBncGeometry() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.24, 0.08),
    new THREE.Vector2(0.19, 0.12),
    new THREE.Vector2(0.19, 0.42),
    new THREE.Vector2(0.14, 0.42),
    new THREE.Vector2(0.14, 0.16),
    new THREE.Vector2(0.04, 0.16),
    new THREE.Vector2(0.04, 0.36),
    new THREE.Vector2(0.001, 0.36),
  ];
  const g = new THREE.LatheGeometry(pts, 24);
  g.rotateX(Math.PI * 0.5);
  return g;
}

// Reusable toggle switch bat handle geometry
function createToggleSwitchGeometry() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.13, 0.0),
    new THREE.Vector2(0.13, 0.09),
    new THREE.Vector2(0.055, 0.12),
    new THREE.Vector2(0.045, 0.38),
    new THREE.Vector2(0.085, 0.46),
    new THREE.Vector2(0.001, 0.48),
  ];
  const g = new THREE.LatheGeometry(pts, 16);
  g.rotateX(Math.PI * 0.5);
  return g;
}

// ============================================================================
// 1. TEKTRONIX 2465B — 400 MHz ANALOG LAB LEGEND (P31 · DUAL-TRACE + READOUT)
// ============================================================================
export function buildTek2465BScene(scene, library, options = {}) {
  const renderer = options.renderer;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  scene.background = new THREE.Color(0x06080b);
  scene.fog = null;
  scene.environment = library.envRT.texture;
  addStudioBenchBackdrop(scene, track, 0x070a0e);

  const lighting = createScopeStudioLighting(scene, {
    keyColor: 0xf4f7ff,
    keyIntensity: 1.75,
    rimColor: 0x6ca4e8,
    rimIntensity: 0.92,
    crtGlowColor: 0x24ff94,
    crtPos: [-1.1, 0.05, 1.5],
  });

  // Dynamic beam-drawn CRT vector readout canvas (updates cleanly at ~8Hz without allocations)
  const roCanvas = document.createElement('canvas');
  roCanvas.width = 512;
  roCanvas.height = 512;
  const roCtx = roCanvas.getContext('2d');
  const readoutTex = track(new THREE.CanvasTexture(roCanvas));
  readoutTex.minFilter = THREE.LinearFilter;
  readoutTex.magFilter = THREE.LinearFilter;
  readoutTex.generateMipmaps = false;

  let lastRoText = '';
  const drawTekReadout = (dbVal, freqHz, triggered, idleBlend) => {
    const dbStr = Number.isFinite(dbVal) ? `${dbVal >= 0 ? '+' : ''}${dbVal.toFixed(1)}dB` : '-14.0dB';
    const fStr = freqHz >= 1000 ? `${(freqHz / 1000).toFixed(2)}kHz` : `${Math.round(freqHz)}Hz`;
    const trigStr = idleBlend > 0.65 ? 'AUTO CAL' : (triggered ? "TRIG'D" : 'READY');
    const key = `${dbStr}|${fStr}|${trigStr}`;
    if (key === lastRoText) return;
    lastRoText = key;

    roCtx.clearRect(0, 0, 512, 512);
    roCtx.font = '700 15px "JetBrains Mono", "SF Mono", monospace';
    roCtx.fillStyle = '#ffffff';
    roCtx.textBaseline = 'middle';
    // Top margin Tektronix 2465B CRT vector readout (well clear of graticule 100% line)
    roCtx.textAlign = 'left';
    roCtx.fillText('CH1 200mV~  CH2 200mV~', 32, 26);
    roCtx.textAlign = 'right';
    roCtx.fillText(`A 500uS  ${trigStr}`, 480, 26);
    // Bottom margin live reactive lab readout
    roCtx.textAlign = 'left';
    roCtx.fillText(`LVL ${dbStr}  F0 ${fStr}`, 32, 486);
    roCtx.textAlign = 'right';
    roCtx.fillText('TEK 2465B · 400MHz', 480, 486);
    readoutTex.needsUpdate = true;
  };
  drawTekReadout(-11.4, 440, true, 0);

  // GPU Electron-Beam & P31 Phosphor Persistence Engine (8x10 aspect = 1.25)
  const crtEngine = track(new CrtBeamEngine(renderer, {
    phosphor: 'P31',
    traceMode: TRACE_MODES.DUAL_TRACE,
    tubeAspect: 1.25,
    isSoftwareGl: options.isSoftwareGl,
    hdrFloatSupported: options.hdrFloatSupported,
    beamGain: 0.64,
    beamSigma: 0.0024,
    haloSigma: 0.0115,
    readoutTex,
  }));

  // 8x10 Division Tektronix Etched Graticule (warm amber edge-lit)
  const gratTex = track(createGraticuleTexture(renderer, (ctx, w, h) => {
    const padX = w * 0.06;
    const padY = h * 0.115;
    const gw = w - padX * 2;
    const gh = h - padY * 2;
    ctx.strokeStyle = '#ffbe70';
    ctx.fillStyle = '#ffbe70';

    // Outer frame
    ctx.lineWidth = 2.5;
    ctx.strokeRect(padX, padY, gw, gh);

    // 10 horizontal & 8 vertical major divisions
    ctx.lineWidth = 1.6;
    for (let i = 1; i < 10; i++) {
      const x = padX + (gw * i) / 10;
      ctx.beginPath();
      ctx.moveTo(x, padY);
      ctx.lineTo(x, padY + gh);
      ctx.stroke();
    }
    for (let j = 1; j < 8; j++) {
      const y = padY + (gh * j) / 8;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + gw, y);
      ctx.stroke();
    }

    // 0.2-division sub-ticks along center crosshairs
    const cx = padX + gw * 0.5;
    const cy = padY + gh * 0.5;
    ctx.lineWidth = 2.0;
    for (let i = 0; i <= 50; i++) {
      const x = padX + (gw * i) / 50;
      const tick = i % 5 === 0 ? 11 : 6;
      ctx.beginPath();
      ctx.moveTo(x, cy - tick);
      ctx.lineTo(x, cy + tick);
      ctx.stroke();
    }
    for (let j = 0; j <= 40; j++) {
      const y = padY + (gh * j) / 40;
      const tick = j % 5 === 0 ? 11 : 6;
      ctx.beginPath();
      ctx.moveTo(cx - tick, y);
      ctx.lineTo(cx + tick, y);
      ctx.stroke();
    }

    // 10% and 90% rise-time dashed reference lines + labels
    ctx.save();
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padX, padY + gh * 0.125);
    ctx.lineTo(padX + gw, padY + gh * 0.125);
    ctx.moveTo(padX, padY + gh * 0.875);
    ctx.lineTo(padX + gw, padY + gh * 0.875);
    ctx.stroke();
    ctx.restore();

    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText('100%', padX + 10, padY + 20);
    ctx.fillText('90%', padX + 10, padY + gh * 0.125 - 6);
    ctx.fillText('10%', padX + 10, padY + gh * 0.875 - 6);
    ctx.fillText('0%', padX + 10, padY + gh - 8);
  }, { width: 1024, height: 820 }));

  // 3D Convex 8x10 CRT Assembly positioned slightly left-of-center on full chassis (centered on 4:3!)
  const crtOffsetX = -1.15;
  const crtAssembly = track(createCrtTubeAssembly(renderer, {
    shape: 'rect',
    width: 5.05,
    height: 4.04,
    bulge: 0.24,
    beamTexture: crtEngine.texture,
    graticuleTex: gratTex,
    graticuleColor: 0xff9a34,
    graticuleIntensity: 0.72,
    glassTint: 0x0a1c17,
    barrelDistortion: 0.055,
  }));
  crtAssembly.group.position.set(crtOffsetX, 0.05, 0.04);
  scene.add(crtAssembly.group);

  // Instrument Chassis — Tektronix Blue-Gray Anodized Aluminum + Charcoal Bezel
  const tekMetal = track(createInstrumentMetalPBR(renderer, { style: 'tek-anodized', repeatX: 5, repeatY: 2 }));
  const chassisGeo = track(new THREE.BoxGeometry(22.4, 7.6, 2.2));
  const chassisMat = track(new THREE.MeshStandardMaterial({
    color: 0xb8ccd8,
    map: tekMetal.map,
    normalMap: tekMetal.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: tekMetal.roughnessMap,
    roughness: 0.52,
    metalness: 0.44,
    envMapIntensity: 0.55,
  }));
  const chassis = new THREE.Mesh(chassisGeo, chassisMat);
  chassis.position.set(0, 0, -1.14);
  scene.add(chassis);

  // Front Silkscreened Control Overlay Plane (crisp Tektronix white/cyan lab markings)
  const plateTex = track(createFaceplateLegendTexture(renderer, 2048, 700, (ctx, w, h) => {
    // Charcoal recessed control bays on right & left wings
    ctx.fillStyle = 'rgba(18, 23, 29, 0.86)';
    ctx.fillRect(0, 0, w, h);

    // Tek blue-gray perimeter frame bands
    ctx.strokeStyle = '#4f6d86';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    // Top-right iconic Tektronix 2465B badge strip
    ctx.fillStyle = '#334d64';
    ctx.fillRect(w * 0.56, 36, w * 0.40, 48);
    ctx.fillStyle = '#e8f1f8';
    ctx.font = '700 28px "Inter", system-ui, sans-serif';
    ctx.fillText('Tektronix', w * 0.575, 69);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillText('2465B  400 MHz OSCILLOSCOPE', w * 0.67, 68);

    // Section divider lines & labels for VERTICAL, HORIZONTAL, TRIGGER
    const drawSectionBox = (x, y, bw, bh, title, alignCenter = false) => {
      ctx.strokeStyle = 'rgba(148, 184, 212, 0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, bw, bh);
      const pillW = title.length * 10.5 + 18;
      const pillX = alignCenter ? (x + (bw - pillW) * 0.5) : (x + 14);
      ctx.fillStyle = '#18212b';
      ctx.fillRect(pillX, y - 10, pillW, 20);
      ctx.fillStyle = '#9ec5e6';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.textAlign = alignCenter ? 'center' : 'left';
      ctx.fillText(title, alignCenter ? (x + bw * 0.5) : (x + 22), y + 5);
      ctx.textAlign = 'left';
    };

    drawSectionBox(w * 0.575, 114, w * 0.185, 420, 'VERTICAL CH1 / CH2');
    drawSectionBox(w * 0.772, 114, w * 0.188, 250, 'A / B SWEEP SEC/DIV');
    drawSectionBox(w * 0.772, 386, w * 0.188, 148, 'TRIGGER');
    drawSectionBox(w * 0.06, 114, w * 0.235, 420, 'CRT & CALIBRATOR', true);

    // Engraved calibrated dial ticks around key rotary positions
    const drawDialTicks = (cx, cy, rad, labels) => {
      ctx.strokeStyle = '#cbd8e4';
      ctx.fillStyle = '#cbd8e4';
      ctx.lineWidth = 2;
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI * 1.25 + (i / 11) * Math.PI * 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (rad + 6), cy + Math.sin(a) * (rad + 6));
        ctx.lineTo(cx + Math.cos(a) * (rad + 14), cy + Math.sin(a) * (rad + 14));
        ctx.stroke();
      }
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(labels, cx, cy + rad + 32);
      ctx.textAlign = 'left';
    };
    drawDialTicks(w * 0.625, 290, 48, 'CH1 VOLTS/DIV');
    drawDialTicks(w * 0.715, 290, 48, 'CH2 VOLTS/DIV');
    drawDialTicks(w * 0.865, 238, 56, 'A/B SEC/DIV');
    drawDialTicks(w * 0.865, 464, 38, 'TRIG LEVEL');
    drawDialTicks(w * 0.11, 240, 34, 'INTENSITY');
    drawDialTicks(w * 0.22, 240, 34, 'FOCUS');
    drawDialTicks(w * 0.11, 395, 34, 'SCALE ILLUM');
    drawDialTicks(w * 0.22, 395, 34, 'READOUT');

    // Bottom BNC input silkscreen labels
    ctx.fillStyle = '#dbe7f3';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CH 1 · 1MΩ 15pF', w * 0.625, 650);
    ctx.fillText('CH 2 · 1MΩ 15pF', w * 0.715, 650);
    ctx.fillText('CH 3 · 0.1/0.5V', w * 0.815, 650);
    ctx.fillText('CH 4 · EXT TRIG', w * 0.905, 650);
    ctx.fillText('CALIBRATOR 0.4V', w * 0.165, 650);
    ctx.textAlign = 'left';
  }));
  const plateGeo = track(new THREE.PlaneGeometry(21.8, 7.2));
  const plateMat = track(new THREE.MeshStandardMaterial({
    map: plateTex,
    normalMap: tekMetal.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.48,
    metalness: 0.32,
    transparent: true,
    envMapIntensity: 0.48,
  }));
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.position.set(0, 0, -0.02);
  scene.add(plateMesh);

  // Deeply Beveled Charcoal CRT Bezel Hood
  const bezelGeo = track(createCrtBezelGeometry({
    shape: 'rect',
    innerW: 4.98,
    innerH: 3.98,
    outerW: 5.76,
    outerH: 4.76,
    cornerRadius: 0.26,
    depth: 0.46,
  }));
  const bezelMat = track(new THREE.MeshStandardMaterial({
    color: 0x161a20,
    roughness: 0.54,
    metalness: 0.18,
    envMapIntensity: 0.55,
  }));
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  bezelMesh.position.set(crtOffsetX, 0.05, -0.02);
  scene.add(bezelMesh);

  // Instanced Silver-Skirted Tektronix Rotary Knobs (single draw call!)
  const knobGeo = track(createSculptedKnobGeometry({ skirtRadius: 0.52, bodyRadius: 0.38, height: 0.52 }));
  const knobMat = track(new THREE.MeshStandardMaterial({
    color: 0x252d36,
    roughness: 0.38,
    metalness: 0.38,
    envMapIntensity: 0.85,
  }));
  const knobTransforms = [
    // Right vertical/timebase main dials
    { x: 2.75, y: 0.45, z: -0.02, s: 1.02, rz: 0.35 },   // CH1 Volts/Div
    { x: 4.72, y: 0.45, z: -0.02, s: 1.02, rz: -0.42 },  // CH2 Volts/Div
    { x: 7.95, y: 0.96, z: -0.02, s: 1.24, rz: 0.85 },   // A/B Sec/Div large dial
    { x: 7.95, y: -1.24, z: -0.02, s: 0.82, rz: 0.20 },  // Trigger Level
    // Upper position trimmers
    { x: 2.75, y: 1.95, z: -0.02, s: 0.56, rz: 0.1 },
    { x: 4.72, y: 1.95, z: -0.02, s: 0.56, rz: -0.2 },
    { x: 6.55, y: 1.95, z: -0.02, s: 0.54, rz: 0.4 },
    { x: 9.25, y: 1.95, z: -0.02, s: 0.54, rz: -0.6 },
    // Left CRT display controls (revealed on 16:9 / 21:9 / 32:9!)
    { x: -8.50, y: 1.02, z: -0.02, s: 0.72, rz: 0.5 },   // Intensity
    { x: -6.10, y: 1.02, z: -0.02, s: 0.72, rz: -0.3 },  // Focus
    { x: -8.50, y: -0.58, z: -0.02, s: 0.72, rz: 0.9 },  // Scale Illum
    { x: -6.10, y: -0.58, z: -0.02, s: 0.72, rz: 0.15 }, // Readout
  ];
  scene.add(createInstancedParts(knobGeo, knobMat, knobTransforms));

  // Brushed Silver Aluminum Center Caps on all Knobs (1 draw call!)
  const capGeo = track(new THREE.CylinderGeometry(0.24, 0.26, 0.08, 28));
  capGeo.rotateX(Math.PI * 0.5);
  const silverMat = track(new THREE.MeshStandardMaterial({
    color: 0xd8e0e8,
    roughness: 0.22,
    metalness: 0.90,
    envMapIntensity: 1.15,
  }));
  scene.add(createInstancedParts(capGeo, silverMat, knobTransforms.map((k) => ({
    x: k.x,
    y: k.y,
    z: k.z + 0.51 * k.s,
    s: k.s,
  }))));

  // Instanced Recessed BNC Bayonet Input Connectors (1 draw call!)
  const bncGeo = track(createBncGeometry());
  const bncPositions = [
    { x: 2.75, y: -2.42, z: -0.02, s: 1.15 },
    { x: 4.72, y: -2.42, z: -0.02, s: 1.15 },
    { x: 6.85, y: -2.42, z: -0.02, s: 1.15 },
    { x: 8.85, y: -2.42, z: -0.02, s: 1.15 },
    { x: -7.30, y: -2.42, z: -0.02, s: 1.05 },
  ];
  scene.add(createInstancedParts(bncGeo, silverMat, bncPositions));

  // Illuminated Lab Micro-LEDs (TRIG'D green, READY amber, CH1/CH2 active)
  const ledGeo = track(new THREE.SphereGeometry(0.085, 16, 12));
  const trigLedMat = track(new THREE.MeshStandardMaterial({
    color: 0x164224,
    emissive: new THREE.Color(0x22ff88),
    emissiveIntensity: 2.2,
    roughness: 0.22,
  }));
  const trigLed = new THREE.Mesh(ledGeo, trigLedMat);
  trigLed.position.set(7.10, -0.58, 0.02);
  scene.add(trigLed);

  const readyLedMat = track(new THREE.MeshStandardMaterial({
    color: 0x3b180c,
    emissive: new THREE.Color(0xff5a22),
    emissiveIntensity: 1.75,
    roughness: 0.22,
  }));
  const readyLed = new THREE.Mesh(ledGeo, readyLedMat);
  readyLed.position.set(7.65, -0.58, 0.02);
  scene.add(readyLed);

  const powerLed = new THREE.Mesh(ledGeo, trigLedMat);
  powerLed.position.set(-9.4, -2.42, 0.02);
  scene.add(powerLed);

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: -0.55,
    targetY: 0.05,
    targetZ: 0.0,
    lookOffsetX: 0.55, // Cleanly frames full CRT + Tektronix badge + CH1/CH2 column on 4:3; reveals full front panel on 16:9..32:9!
    heroHalfHeight: 3.15,
    heroHalfWidth: 4.15,
    vFovDeg: 32,
    verticalMargin: 1.16,
    horizontalMargin: 1.12,
  });

  let frameCounter = 0;

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 32,
    initialTime: 2.4,
    exposure: 1.02,
    chromatic: 0.0006,
    vignette: 0.20,
    grain: 0.011,
    anamorphic: 0.18,
    anamorphicTint: 0x5effb8,
    bloom: { threshold: 1.42, strength: 0.34, radius: 0.28 },
    cameraConfig: { baseDist: 12.2, heroHalfWidth: 4.5, margin: 1.12, minFactor: 0.92, maxFactor: 1.42 },

    warmup(ren, steps = 42, audioData = null, opts = {}) {
      crtEngine.warmup(ren, Math.min(steps, 46), {
        scopeWaveTex: opts.audioTextures?.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 1.0,
        startTime: 2.0,
      });
    },

    update({ ballistics, camera, yaw, pitch, aspect, stageRig = 0, audioTextures }) {
      const b = ballistics;
      rig.update(camera, { time: b.time, aspect, yaw, pitch });
      lighting.applyStageRig(stageRig, b.energy);
      crtAssembly.setRigMode(stageRig);
      crtAssembly.update(b.time);

      trigLedMat.emissiveIntensity = audioTextures?.triggered ? (2.1 + b.spectralFlux * 1.4) : 0.45;
      readyLedMat.emissiveIntensity = 1.4 + b.energy * 0.9;

      frameCounter += 1;
      if (frameCounter % 6 === 1) {
        drawTekReadout(b.levelDb, b.fundamentalHz, audioTextures?.triggered, b.idleBlend);
      }

      return { anamorphic: 0.16 + b.dropEnergy * 0.10 };
    },

    preRender(ren, _cam, { dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
      crtEngine.step(ren, {
        scopeWaveTex: audioTextures?.scopeWaveTex,
        dt,
        time,
        energy: ballistics?.energy ?? 0.45,
        flux: ballistics?.spectralFlux ?? 0.1,
        transient: ballistics?.fastTransient ?? ballistics?.spectralFlux ?? 0,
        idleBlend: ballistics?.idleBlend ?? 0,
        decayMul: phosphorDecayMul,
      });
    },

    getBeamTexture() { return crtEngine.texture; },
    getCrtTelemetry() { return crtEngine.getTelemetry(); },
    dispose() { disposables.forEach((d) => d.dispose?.()); },
  };
}

// ============================================================================
// 2. MARANTZ 2130 / 4400 — GOLDEN-ERA HI-FI GYRO-TOUCH SCOPE (P1 · X-Y LISSAJOUS)
// ============================================================================
export function buildMarantz2130Scene(scene, library, options = {}) {
  const renderer = options.renderer;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  scene.background = new THREE.Color(0x070605);
  scene.fog = null;
  scene.environment = library.envRT.texture;
  addStudioBenchBackdrop(scene, track, 0x0a0807);

  const lighting = createScopeStudioLighting(scene, {
    keyColor: 0xfff0d8,
    keyIntensity: 1.38,
    rimColor: 0x6ea4f0,
    rimIntensity: 0.72,
    crtGlowColor: 0x3cff58,
    crtPos: [-2.4, 0.35, 1.5],
  });

  // GPU Electron-Beam & P1 Warm Vintage Hi-Fi Emerald Phosphor Engine (1:1 circle!)
  const crtEngine = track(new CrtBeamEngine(renderer, {
    phosphor: 'P1',
    traceMode: TRACE_MODES.XY,
    tubeAspect: 1.0,
    isSoftwareGl: options.isSoftwareGl,
    hdrFloatSupported: options.hdrFloatSupported,
    beamGain: 0.62,
    beamSigma: 0.0025,
    haloSigma: 0.012,
  }));

  // Marantz Circular Crosshair + Concentric Phase Rings Graticule
  const gratTex = track(createGraticuleTexture(renderer, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = w * 0.46;
    ctx.strokeStyle = '#90ffa8';
    ctx.fillStyle = '#90ffa8';
    ctx.lineWidth = 2.0;

    // Outer calibrated circle & inner concentric rings
    for (const frac of [0.28, 0.56, 0.84, 0.98]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Diagonal L/R 45° stereo balance axes + vertical/horizontal crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([8, 10]);
    ctx.lineWidth = 1.4;
    const d = R * 0.7071;
    ctx.beginPath();
    ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx + d, cy + d);
    ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx - d, cy + d);
    ctx.stroke();
    ctx.restore();

    // Fine ticks along center axes
    ctx.lineWidth = 2.0;
    for (let i = -8; i <= 8; i++) {
      if (i === 0) continue;
      const off = (R * i) / 9;
      ctx.beginPath();
      ctx.moveTo(cx + off, cy - 8); ctx.lineTo(cx + off, cy + 8);
      ctx.moveTo(cx - 8, cy + off); ctx.lineTo(cx + 8, cy + off);
      ctx.stroke();
    }

    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MONO', cx, cy - R * 0.88);
    ctx.fillText('L', cx - R * 0.62, cy - R * 0.56);
    ctx.fillText('R', cx + R * 0.62, cy - R * 0.56);
  }, { width: 1024, height: 1024 }));

  // 1:1 Perfect Circle CRT Tube positioned on left side of iconic Marantz blackout window (centered on 4:3!)
  const crtX = -2.20;
  const crtY = 0.52;
  const crtAssembly = track(createCrtTubeAssembly(renderer, {
    shape: 'circle',
    radius: 2.18,
    bulge: 0.30,
    beamTexture: crtEngine.texture,
    graticuleTex: gratTex,
    graticuleColor: 0x70ff88,
    graticuleIntensity: 0.58,
    glassTint: 0x0b1a0e,
    barrelDistortion: 0.085,
  }));
  crtAssembly.group.position.set(crtX, crtY, 0.04);
  scene.add(crtAssembly.group);

  // Brushed Champagne-Gold Anodized Aluminum Faceplate
  const goldPbr = track(createInstrumentMetalPBR(renderer, { style: 'brushed-gold', repeatX: 6, repeatY: 2 }));
  const chassisGeo = track(new THREE.BoxGeometry(24.0, 7.8, 2.2));
  const chassisMat = track(new THREE.MeshStandardMaterial({
    color: 0xdccaa4,
    map: goldPbr.map,
    normalMap: goldPbr.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: goldPbr.roughnessMap,
    roughness: 0.44,
    metalness: 0.72,
    envMapIntensity: 0.70,
  }));
  const chassis = new THREE.Mesh(chassisGeo, chassisMat);
  chassis.position.set(0, 0, -1.16);
  scene.add(chassis);

  // Recessed Satin-Black Upper Dial Window with Iconic Royal-Blue Marantz Backlit Tuning Scale!
  const dialTex = track(createFaceplateLegendTexture(renderer, 2048, 512, (ctx, w, h) => {
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, w, h);

    // Subtle warm incandescent edge-lamp wash along tuning glass borders
    const rightGrad = ctx.createLinearGradient(w * 0.42, 0, w * 0.94, 0);
    rightGrad.addColorStop(0, 'rgba(14, 72, 230, 0.14)');
    rightGrad.addColorStop(0.5, 'rgba(20, 118, 255, 0.24)');
    rightGrad.addColorStop(1, 'rgba(14, 72, 230, 0.14)');
    ctx.fillStyle = rightGrad;
    ctx.fillRect(w * 0.40, 48, w * 0.56, h - 96);

    // Iconic Marantz royal-blue backlit FM / AM frequency scale on right ultrawide wing!
    ctx.fillStyle = '#2ea4ff';
    ctx.font = '700 30px "Inter", system-ui, sans-serif';
    ctx.fillText('FM  88   90   92   94   96   98  100  102  104  106  108 MHz', w * 0.43, 185);
    ctx.fillStyle = '#5ec4ff';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText('AM  55   60   70   80  100  120  140  160 x10 kHz', w * 0.43, 258);

    // Calibrated blue frequency hash scale
    ctx.strokeStyle = '#3cb4ff';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 40; i++) {
      const x = w * 0.43 + (w * 0.51 * i) / 40;
      const th = i % 5 === 0 ? 28 : 14;
      ctx.beginPath();
      ctx.moveTo(x, 212);
      ctx.lineTo(x, 212 - th);
      ctx.stroke();
    }

    // Glowing Marantz Stereo / Audio / Tuning indicator lamps
    ctx.fillStyle = '#ff3838';
    ctx.font = '700 24px "Inter", system-ui, sans-serif';
    ctx.fillText('STEREO', w * 0.43, 108);
    ctx.fillStyle = '#ffb844';
    ctx.fillText('AUDIO', w * 0.54, 108);
    ctx.fillStyle = '#38d8ff';
    ctx.fillText('QUADRATURE · SCOPE', w * 0.65, 108);

    // Subtle glowing amber tuning needle at 98.5 MHz
    ctx.strokeStyle = '#ff7228';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w * 0.675, 130);
    ctx.lineTo(w * 0.675, 310);
    ctx.stroke();

    // Left ultrawide wing vintage Marantz Model 2130 insignia (inset cleanly for 21:9/32:9 legibility)
    ctx.fillStyle = '#48b8ff';
    ctx.font = 'italic 700 38px Georgia, serif';
    ctx.fillText('marantz', w * 0.085, 128);
    ctx.fillStyle = '#8ccaff';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.fillText('MODEL 2130 STEREO TUNER', w * 0.085, 168);
    ctx.fillText('GYRO-TOUCH OSCILLOSCOPE', w * 0.085, 196);
    ctx.fillStyle = '#ffb844';
    ctx.fillText('SIGNAL STRENGTH', w * 0.085, 290);
    // Warm analog meter bar graphics
    ctx.strokeStyle = '#38b4ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(w * 0.085, 312, w * 0.145, 86);
    ctx.fillStyle = 'rgba(40, 160, 255, 0.25)';
    ctx.fillRect(w * 0.085 + 6, 318, w * 0.105, 74);
  }));
  const dialGeo = track(new THREE.PlaneGeometry(22.2, 4.9));
  const dialMat = track(new THREE.MeshStandardMaterial({
    map: dialTex,
    emissiveMap: dialTex,
    emissive: new THREE.Color(0x98d4ff),
    emissiveIntensity: 1.25,
    roughness: 0.12,
    metalness: 0.08,
    envMapIntensity: 0.95,
  }));
  const dialMesh = new THREE.Mesh(dialGeo, dialMat);
  dialMesh.position.set(0, 0.56, -0.04);
  scene.add(dialMesh);

  // Lower Champagne-Gold Silkscreen Legend Strip (knob labels beneath the black dial window)
  const lowerTex = track(createFaceplateLegendTexture(renderer, 2048, 220, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#1b1610';
    ctx.font = '700 22px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    const labels = [
      ['POWER', 0.11], ['AUDIO', 0.20], ['DISPLAY', 0.29],
      ['H-POS', 0.39], ['V-POS', 0.48], ['BRILLIANCE', 0.58],
      ['FOCUS', 0.68], ['GYRO-TOUCH TUNING', 0.84],
    ];
    for (const [txt, fx] of labels) {
      ctx.fillText(txt, w * fx, 48);
    }
    ctx.font = 'italic 700 28px Georgia, serif';
    ctx.fillText('marantz', w * 0.055, 165);
  }));
  const lowerPlate = new THREE.Mesh(
    track(new THREE.PlaneGeometry(23.2, 2.3)),
    track(new THREE.MeshStandardMaterial({ map: lowerTex, transparent: true, roughness: 0.35, metalness: 0.3 }))
  );
  lowerPlate.position.set(0, -2.75, -0.03);
  scene.add(lowerPlate);

  // Machined Black-Anodized Circular CRT Bezel with Inner Gold Trim Ring
  const bezelGeo = track(createCrtBezelGeometry({
    shape: 'circle',
    innerRadius: 2.15,
    outerRadius: 2.48,
    depth: 0.38,
  }));
  const blackBezelMat = track(new THREE.MeshStandardMaterial({
    color: 0x121316,
    roughness: 0.32,
    metalness: 0.68,
    envMapIntensity: 0.95,
  }));
  const bezelMesh = new THREE.Mesh(bezelGeo, blackBezelMat);
  bezelMesh.position.set(crtX, crtY, -0.02);
  scene.add(bezelMesh);

  const goldTrimGeo = track(new THREE.TorusGeometry(2.47, 0.055, 16, 72));
  const goldTrimMat = track(new THREE.MeshStandardMaterial({
    color: 0xe6ca8c,
    roughness: 0.20,
    metalness: 0.94,
    envMapIntensity: 1.25,
  }));
  const goldTrim = new THREE.Mesh(goldTrimGeo, goldTrimMat);
  goldTrim.position.set(crtX, crtY, 0.38);
  scene.add(goldTrim);

  // Instanced Machined Champagne-Gold & Silver Marantz Knobs along the lower deck (1 draw call!)
  const knobGeo = track(createSculptedKnobGeometry({ skirtRadius: 0.56, bodyRadius: 0.44, height: 0.54 }));
  const goldKnobMat = track(new THREE.MeshStandardMaterial({
    color: 0xdec89c,
    map: goldPbr.map,
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.20,
  }));
  const knobList = [
    { x: -7.1, y: -2.75, z: -0.02, s: 0.82 },
    { x: -4.9, y: -2.75, z: -0.02, s: 0.82 },
    { x: -2.6, y: -2.75, z: -0.02, s: 0.76 },
    { x: -0.4, y: -2.75, z: -0.02, s: 0.76 },
    { x: 1.8, y: -2.75, z: -0.02, s: 0.82 },
    { x: 4.1, y: -2.75, z: -0.02, s: 0.82 },
  ];
  scene.add(createInstancedParts(knobGeo, goldKnobMat, knobList));

  // Signature Marantz Horizontal Gyro-Touch Tuning Thumbwheel on right wing!
  const wheelGeo = track(new THREE.CylinderGeometry(0.62, 0.62, 2.3, 36));
  wheelGeo.rotateZ(Math.PI * 0.5);
  const wheel = new THREE.Mesh(wheelGeo, goldKnobMat);
  wheel.position.set(7.85, -2.78, -0.18);
  scene.add(wheel);

  // Blue Royal Backlight Glow Light spilling softly across right tuning bay
  const blueLamp = new THREE.PointLight(0x2888ff, 2.4, 14, 2.0);
  blueLamp.position.set(5.2, 0.6, 2.2);
  scene.add(blueLamp);

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: crtX + 0.35,
    targetY: 0.05,
    targetZ: 0.0,
    lookOffsetX: 1.80, // Cleanly frames 1:1 circular CRT + lower gold knobs on 4:3; reveals iconic Marantz blue tuning glass on ultrawide!
    heroHalfHeight: 3.30,
    heroHalfWidth: 3.75,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.14,
  });

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 32,
    initialTime: 2.8,
    exposure: 1.02,
    chromatic: 0.0006,
    vignette: 0.18,
    grain: 0.011,
    anamorphic: 0.18,
    anamorphicTint: 0x62ff82,
    bloom: { threshold: 1.40, strength: 0.36, radius: 0.30 },
    cameraConfig: { baseDist: 12.0, heroHalfWidth: 4.2, margin: 1.14, minFactor: 0.92, maxFactor: 1.42 },

    warmup(ren, steps = 42, audioData = null, opts = {}) {
      crtEngine.warmup(ren, Math.min(steps, 46), {
        scopeWaveTex: opts.audioTextures?.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 0.95,
        startTime: 2.0,
      });
    },

    update({ ballistics, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const b = ballistics;
      rig.update(camera, { time: b.time, aspect, yaw, pitch });
      lighting.applyStageRig(stageRig, b.energy);
      crtAssembly.setRigMode(stageRig);
      crtAssembly.update(b.time);
      dialMat.emissiveIntensity = (stageRig === 3 ? 1.55 : 1.25) + b.energy * 0.25;
      blueLamp.intensity = (stageRig === 3 ? 2.6 : 2.2) + b.energy * 0.6;
      return { anamorphic: 0.16 + b.dropEnergy * 0.10 };
    },

    preRender(ren, _cam, { dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
      crtEngine.step(ren, {
        scopeWaveTex: audioTextures?.scopeWaveTex,
        dt,
        time,
        energy: ballistics?.energy ?? 0.45,
        flux: ballistics?.spectralFlux ?? 0.1,
        transient: ballistics?.fastTransient ?? ballistics?.spectralFlux ?? 0,
        idleBlend: ballistics?.idleBlend ?? 0,
        decayMul: phosphorDecayMul,
      });
    },

    getBeamTexture() { return crtEngine.texture; },
    getCrtTelemetry() { return crtEngine.getTelemetry(); },
    dispose() { disposables.forEach((d) => d.dispose?.()); },
  };
}

// ============================================================================
// 3. McINTOSH MPI-4 — BLACK-GLASS AUDIOPHILE INDICATOR (P1 · SWEPT SPECTRUM)
// ============================================================================
export function buildMcIntoshMpi4Scene(scene, library, options = {}) {
  const renderer = options.renderer;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  scene.background = new THREE.Color(0x030406);
  scene.fog = null;
  scene.environment = library.envRT.texture;
  addStudioBenchBackdrop(scene, track, 0x050609);

  const lighting = createScopeStudioLighting(scene, {
    keyColor: 0xf6f8ff,
    keyIntensity: 2.15,
    rimColor: 0x86c8ff,
    rimIntensity: 1.05,
    crtGlowColor: 0x26ff78,
    crtPos: [0, 0.30, 1.5],
  });

  // GPU Electron-Beam & P1 Emerald Phosphor Engine — Swept Audio Spectrum + Phase Vector
  const crtEngine = track(new CrtBeamEngine(renderer, {
    phosphor: 'P1',
    traceMode: TRACE_MODES.SWEPT_SPECTRUM,
    tubeAspect: 1.0,
    isSoftwareGl: options.isSoftwareGl,
    hdrFloatSupported: options.hdrFloatSupported,
    beamGain: 0.64,
    beamSigma: 0.0025,
    haloSigma: 0.012,
  }));

  // McIntosh Logarithmic Frequency & dB Circular Graticule
  const gratTex = track(createGraticuleTexture(renderer, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = w * 0.46;
    ctx.strokeStyle = '#60ff9e';
    ctx.fillStyle = '#60ff9e';
    ctx.lineWidth = 1.9;

    // Outer calibrated ring
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Horizontal dB lines (-30dB to 0dB) clipped cleanly inside the circular tube
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
    ctx.clip();

    const dbRows = [
      { y: cy - R * 0.58, label: '0 dB' },
      { y: cy - R * 0.26, label: '-10' },
      { y: cy + R * 0.06, label: '-20' },
      { y: cy + R * 0.38, label: '-30' },
      { y: cy + R * 0.66, label: '-40' },
    ];
    for (const row of dbRows) {
      ctx.beginPath();
      ctx.moveTo(cx - R, row.y);
      ctx.lineTo(cx + R, row.y);
      ctx.stroke();
    }

    // Logarithmic frequency vertical lines (20Hz .. 20kHz)
    const freqs = [
      { f: -0.72, lbl: '20' },
      { f: -0.44, lbl: '100' },
      { f: -0.14, lbl: '500' },
      { f: 0.14, lbl: '2k' },
      { f: 0.44, lbl: '8k' },
      { f: 0.72, lbl: '20k' },
    ];
    for (const fr of freqs) {
      const x = cx + fr.f * R;
      ctx.beginPath();
      ctx.moveTo(x, cy - R);
      ctx.lineTo(x, cy + R);
      ctx.stroke();
    }
    ctx.restore();

    ctx.font = '700 17px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    for (const row of dbRows) {
      ctx.fillText(row.label, cx - R * 0.74, row.y - 6);
    }
    ctx.textAlign = 'center';
    for (const fr of freqs) {
      ctx.fillText(fr.lbl, cx + fr.f * R, cy + R * 0.80);
    }
  }, { width: 1024, height: 1024 }));

  // 1:1 Perfect Circle CRT centered majestically in McIntosh obsidian glass panel with generous top & bottom clearance
  const crtAssembly = track(createCrtTubeAssembly(renderer, {
    shape: 'circle',
    radius: 1.90,
    bulge: 0.25,
    beamTexture: crtEngine.texture,
    graticuleTex: gratTex,
    graticuleColor: 0x38ff8c,
    graticuleIntensity: 0.62,
    glassTint: 0x07180d,
    barrelDistortion: 0.08,
  }));
  crtAssembly.group.position.set(0, 0.36, 0.04);
  scene.add(crtAssembly.group);

  // Mirror-Finish Back-Painted Obsidian Black Glass Front Panel!
  const glassPbr = track(createInstrumentMetalPBR(renderer, { style: 'black-glass', repeatX: 3, repeatY: 2 }));
  const chassisGeo = track(new THREE.BoxGeometry(23.6, 7.8, 2.0));
  const obsidianMat = track(new THREE.MeshStandardMaterial({
    color: 0x080a0d,
    map: glassPbr.map,
    normalMap: glassPbr.normalMap,
    normalScale: new THREE.Vector2(0.12, 0.12),
    roughness: 0.06,
    metalness: 0.18,
    envMapIntensity: 1.65,
  }));
  const chassis = new THREE.Mesh(chassisGeo, obsidianMat);
  chassis.position.set(0, 0, -1.04);
  scene.add(chassis);

  // Iconic McIntosh Backlit Emerald-Green & Ruby-Red Glass Legends
  const mcTex = track(createFaceplateLegendTexture(renderer, 2048, 700, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);

    // Subtle left wing technical label (no duplicate McIntosh/MPI-4 header!)
    ctx.fillStyle = '#38f590';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('ALL SOLID STATE · AUDIO', w * 0.065, 118);
    ctx.fillStyle = 'rgba(86, 255, 158, 0.72)';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.fillText('DUAL-CHANNEL PEAK MONITOR', w * 0.065, 150);

    // Right ultrawide wing backlit audio telemetry badges
    ctx.textAlign = 'right';
    ctx.fillStyle = '#24f580';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText('SPECTRUM · STEREO VECTOR', w * 0.935, 118);
    ctx.fillStyle = '#ff3848';
    ctx.font = '700 20px "Inter", system-ui, sans-serif';
    ctx.fillText('POWER  ●   CALIBRATED', w * 0.935, 150);

    // Flanking illuminated emerald/amber/ruby segmented LED dB bargraph meters on ultrawide wings
    const drawSideMeter = (bx, label) => {
      const mw = 186;
      const mh = 296;
      const my = 196;
      ctx.fillStyle = 'rgba(3, 8, 6, 0.88)';
      ctx.fillRect(bx, my, mw, mh);
      ctx.strokeStyle = 'rgba(42, 240, 128, 0.58)';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, my, mw, mh);

      ctx.fillStyle = '#40ff96';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + mw * 0.5, my + 24);

      const segs = 16;
      const segH = 8;
      const segGap = 5.5;
      const topY = my + 48;
      const leftColX = bx + 26;
      const rightColX = bx + mw - 66;
      const colW = 40;
      const ticks = [
        [0, '+3'],
        [2, '0'],
        [5, '-6'],
        [8, '-12'],
        [11, '-20'],
        [15, '-40'],
      ];
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      for (const [idx, txt] of ticks) {
        const ty = topY + idx * (segH + segGap) + segH - 1;
        ctx.fillStyle = idx <= 1 ? 'rgba(255, 76, 86, 0.9)' : 'rgba(110, 255, 175, 0.72)';
        ctx.fillText(txt, bx + mw * 0.5, ty);
      }

      for (let i = 0; i < segs; i++) {
        const sy = topY + i * (segH + segGap);
        // Recessed dim housing behind each crisp LED cell
        ctx.fillStyle = 'rgba(22, 42, 32, 0.55)';
        ctx.fillRect(leftColX, sy, colW, segH);
        ctx.fillRect(rightColX, sy, colW, segH);

        const col = i < 2 ? '#ff3848' : (i < 5 ? '#ffb838' : '#24f080');
        ctx.fillStyle = col;
        // Static calibrated scale bar illumination profile with crisp micro-bezel inset
        const litL = i >= 3;
        const litR = i >= 2;
        if (litL) ctx.fillRect(leftColX + 1.5, sy + 1, colW - 3, segH - 2);
        if (litR) ctx.fillRect(rightColX + 1.5, sy + 1, colW - 3, segH - 2);
      }

      ctx.fillStyle = 'rgba(120, 255, 185, 0.78)';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText('A', leftColX + colW * 0.5, my + mh - 14);
      ctx.fillText('B', rightColX + colW * 0.5, my + mh - 14);
    };
    drawSideMeter(w * 0.068, 'LEFT CHANNEL dB');
    drawSideMeter(w * 0.841, 'RIGHT CHANNEL dB');

    // Single centered top backlit McIntosh MPI-4 emblem clearly above the circular chrome CRT bezel!
    ctx.textAlign = 'center';
    ctx.fillStyle = '#26f582';
    ctx.font = '700 32px Georgia, serif';
    ctx.fillText('McIntosh', w * 0.50, 44);
    ctx.fillStyle = '#7affb4';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText('MPI-4  MAXIMUM PERFORMANCE INDICATOR', w * 0.50, 72);

    // Bottom illuminated emerald rotary control legends (cleanly below chrome CRT bezel with zero overlap!)
    ctx.fillStyle = '#38f590';
    ctx.font = '700 18px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    const bLabels = [
      ['INPUT', 0.14], ['DISPLAY', 0.25], ['H-GAIN', 0.36],
      ['INTENSITY', 0.50], ['V-GAIN', 0.64], ['SWEEP', 0.75], ['POWER', 0.86],
    ];
    for (const [lbl, fx] of bLabels) {
      ctx.fillText(lbl, w * fx, 580);
    }
    // Thin McIntosh illuminated green horizontal hairline divider clearly below CRT ring
    ctx.strokeStyle = 'rgba(48, 248, 136, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.05, 546);
    ctx.lineTo(w * 0.95, 546);
    ctx.stroke();
  }));
  const mcPlate = new THREE.Mesh(
    track(new THREE.PlaneGeometry(22.6, 7.4)),
    track(new THREE.MeshStandardMaterial({
      map: mcTex,
      emissiveMap: mcTex,
      emissive: new THREE.Color(0xc8ffe0),
      emissiveIntensity: 1.15,
      transparent: true,
      roughness: 0.08,
      metalness: 0.12,
    }))
  );
  mcPlate.position.set(0, 0, -0.02);
  scene.add(mcPlate);

  // Satin Silver/Chrome Side Endcaps + Top/Bottom Anodized Rails (iconic McIntosh industrial trim!)
  const chromeMat = track(new THREE.MeshStandardMaterial({
    color: 0xe2e6ee,
    roughness: 0.16,
    metalness: 0.95,
    envMapIntensity: 1.35,
  }));
  const sideRailGeo = track(new THREE.BoxGeometry(0.56, 7.9, 2.25));
  const railL = new THREE.Mesh(sideRailGeo, chromeMat);
  railL.position.set(-11.85, 0, -0.96);
  scene.add(railL);
  const railR = new THREE.Mesh(sideRailGeo, chromeMat);
  railR.position.set(11.85, 0, -0.96);
  scene.add(railR);

  const horizRailGeo = track(new THREE.BoxGeometry(24.2, 0.24, 2.18));
  const railTop = new THREE.Mesh(horizRailGeo, chromeMat);
  railTop.position.set(0, 3.88, -0.96);
  scene.add(railTop);
  const railBot = new THREE.Mesh(horizRailGeo, chromeMat);
  railBot.position.set(0, -3.88, -0.96);
  scene.add(railBot);

  // Chrome-Trimmed Circular CRT Bezel (generous clearance below centered MPI-4 header!)
  const bezelGeo = track(createCrtBezelGeometry({
    shape: 'circle',
    innerRadius: 1.87,
    outerRadius: 2.13,
    depth: 0.34,
  }));
  const bezelMat = track(new THREE.MeshStandardMaterial({
    color: 0x101216,
    roughness: 0.24,
    metalness: 0.72,
    envMapIntensity: 1.0,
  }));
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  bezelMesh.position.set(0, 0.36, -0.02);
  scene.add(bezelMesh);

  const chromeRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.12, 0.05, 16, 72)), chromeMat);
  chromeRing.position.set(0, 0.36, 0.35);
  scene.add(chromeRing);

  // Instanced Knurled Black-and-Chrome McIntosh Rotary Knobs (2 draw calls total!)
  const knobGeo = track(createSculptedKnobGeometry({ skirtRadius: 0.54, bodyRadius: 0.44, height: 0.56 }));
  const blackKnobMat = track(new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.28,
    metalness: 0.45,
    envMapIntensity: 0.95,
  }));
  const mcKnobs = [
    { x: -8.1, y: -3.02, z: -0.02, s: 0.90 },
    { x: -5.6, y: -3.02, z: -0.02, s: 0.90 },
    { x: -3.1, y: -3.02, z: -0.02, s: 0.86 },
    { x: 0.0,  y: -3.02, z: -0.02, s: 0.94 },
    { x: 3.1,  y: -3.02, z: -0.02, s: 0.86 },
    { x: 5.6,  y: -3.02, z: -0.02, s: 0.90 },
    { x: 8.1,  y: -3.02, z: -0.02, s: 0.90 },
  ];
  scene.add(createInstancedParts(knobGeo, blackKnobMat, mcKnobs));

  const capGeo = track(new THREE.CylinderGeometry(0.28, 0.30, 0.09, 28));
  capGeo.rotateX(Math.PI * 0.5);
  scene.add(createInstancedParts(capGeo, chromeMat, mcKnobs.map((k) => ({
    x: k.x,
    y: k.y,
    z: k.z + 0.55 * k.s,
    s: k.s,
  }))));

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: 0.0,
    targetY: 0.06,
    targetZ: 0.0,
    lookOffsetX: 0.0,
    heroHalfHeight: 3.40,
    heroHalfWidth: 3.70,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.12,
  });

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 32,
    initialTime: 2.6,
    exposure: 1.04,
    chromatic: 0.0006,
    vignette: 0.18,
    grain: 0.010,
    anamorphic: 0.20,
    anamorphicTint: 0x4cff94,
    bloom: { threshold: 1.38, strength: 0.36, radius: 0.30 },
    cameraConfig: { baseDist: 12.2, heroHalfWidth: 4.3, margin: 1.12, minFactor: 0.92, maxFactor: 1.42 },

    warmup(ren, steps = 42, audioData = null, opts = {}) {
      crtEngine.warmup(ren, Math.min(steps, 46), {
        scopeWaveTex: opts.audioTextures?.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 1.0,
        startTime: 2.0,
      });
    },

    update({ ballistics, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const b = ballistics;
      rig.update(camera, { time: b.time, aspect, yaw, pitch });
      lighting.applyStageRig(stageRig, b.energy);
      crtAssembly.setRigMode(stageRig);
      crtAssembly.update(b.time);
      mcPlate.material.emissiveIntensity = (stageRig === 3 ? 1.38 : 1.12) + b.energy * 0.16;
      return { anamorphic: 0.18 + b.dropEnergy * 0.12 };
    },

    preRender(ren, _cam, { dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
      crtEngine.step(ren, {
        scopeWaveTex: audioTextures?.scopeWaveTex,
        dt,
        time,
        energy: ballistics?.energy ?? 0.45,
        flux: ballistics?.spectralFlux ?? 0.1,
        transient: ballistics?.fastTransient ?? ballistics?.spectralFlux ?? 0,
        idleBlend: ballistics?.idleBlend ?? 0,
        decayMul: phosphorDecayMul,
      });
    },

    getBeamTexture() { return crtEngine.texture; },
    getCrtTelemetry() { return crtEngine.getTelemetry(); },
    dispose() { disposables.forEach((d) => d.dispose?.()); },
  };
}

// ============================================================================
// 4. TEKTRONIX 545B — 1960s VACUUM-TUBE DUAL-PHOSPHOR TITAN (P7 BLUE->AMBER!)
// ============================================================================
export function buildTek545BScene(scene, library, options = {}) {
  const renderer = options.renderer;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  scene.background = new THREE.Color(0x060608);
  scene.fog = null;
  scene.environment = library.envRT.texture;
  addStudioBenchBackdrop(scene, track, 0x090a0c);

  const lighting = createScopeStudioLighting(scene, {
    keyColor: 0xffeeda,
    keyIntensity: 1.48,
    rimColor: 0x7aa4d8,
    rimIntensity: 0.72,
    crtGlowColor: 0xffb440,
    crtPos: [-1.45, 0.20, 1.5],
  });

  // GPU Electron-Beam & P7 Dual-Layer Cascade Phosphor Engine (440nm blue-white -> 560nm amber-gold!)
  const crtEngine = track(new CrtBeamEngine(renderer, {
    phosphor: 'P7',
    traceMode: TRACE_MODES.P7_CASCADE_XY,
    tubeAspect: 1.0,
    isSoftwareGl: options.isSoftwareGl,
    hdrFloatSupported: options.hdrFloatSupported,
    beamGain: 0.60,
    beamSigma: 0.0024,
    haloSigma: 0.0115,
  }));

  // Vintage Tektronix 545B Red Edge-Lit Circular Graticule (cm grid inside thick circular flange)
  const gratTex = track(createGraticuleTexture(renderer, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = w * 0.46;
    ctx.strokeStyle = '#ff6248';
    ctx.fillStyle = '#ff6248';
    ctx.lineWidth = 2.0;

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
    ctx.clip();

    // 10x8 cm divisions inscribed in 5-inch round CRT
    const step = (R * 1.72) / 10;
    for (let i = -5; i <= 5; i++) {
      const x = cx + i * step;
      ctx.beginPath();
      ctx.moveTo(x, cy - R);
      ctx.lineTo(x, cy + R);
      ctx.stroke();
    }
    for (let j = -4; j <= 4; j++) {
      const y = cy + j * step;
      ctx.beginPath();
      ctx.moveTo(cx - R, y);
      ctx.lineTo(cx + R, y);
      ctx.stroke();
    }

    // Center sub-divisions
    ctx.lineWidth = 2.4;
    for (let k = -25; k <= 25; k++) {
      const off = (k * step) / 5;
      ctx.beginPath();
      ctx.moveTo(cx + off, cy - 8); ctx.lineTo(cx + off, cy + 8);
      ctx.moveTo(cx - 8, cy + off); ctx.lineTo(cx + 8, cy + off);
      ctx.stroke();
    }
    ctx.restore();
  }, { width: 1024, height: 1024 }));

  const crtX = -1.45;
  const crtY = 0.25;
  const crtAssembly = track(createCrtTubeAssembly(renderer, {
    shape: 'circle',
    radius: 2.26,
    bulge: 0.36, // Thick 1960s 5-inch borosilicate crown dome!
    beamTexture: crtEngine.texture,
    graticuleTex: gratTex,
    graticuleColor: 0xff3c2e, // Classic warm ruby-red edge-lit 545B graticule!
    graticuleIntensity: 0.72,
    glassTint: 0x10141c,
    barrelDistortion: 0.095,
  }));
  crtAssembly.group.position.set(crtX, crtY, 0.06);
  scene.add(crtAssembly.group);

  // Industrial Slate/Charcoal Crinkle-Enamel Steel Chassis
  const crinkle = track(createInstrumentMetalPBR(renderer, { style: 'crinkle-steel', repeatX: 6, repeatY: 3 }));
  const chassisGeo = track(new THREE.BoxGeometry(23.6, 8.0, 2.4));
  const chassisMat = track(new THREE.MeshStandardMaterial({
    color: 0xa4b0bc,
    map: crinkle.map,
    normalMap: crinkle.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: crinkle.roughnessMap,
    roughness: 0.78,
    metalness: 0.22,
    envMapIntensity: 0.45,
  }));
  const chassis = new THREE.Mesh(chassisGeo, chassisMat);
  chassis.position.set(0, 0, -1.24);
  scene.add(chassis);

  // Vintage 1960s White Engraved Silkscreening + Time Base A/B Bay
  const plateTex = track(createFaceplateLegendTexture(renderer, 2048, 700, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);

    // Subtle vintage Tektronix gray-blue anodized sub-panel lines
    ctx.strokeStyle = 'rgba(235, 240, 245, 0.72)';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, w - 56, h - 56);

    // Classic 1960s Tektronix Type 545B engraved emblem
    ctx.fillStyle = '#eef2f6';
    ctx.font = '700 32px "Inter", system-ui, sans-serif';
    ctx.fillText('TEKTRONIX', w * 0.58, 84);
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillStyle = '#c8d6e2';
    ctx.fillText('TYPE 545B OSCILLOSCOPE · P7 CASCADE', w * 0.58, 118);

    // Engraved dial rings for TIME BASE A, TIME BASE B, STABILITY, TRIGGERING
    const drawRetroDial = (cx, cy, rad, title) => {
      ctx.strokeStyle = '#e2e8ee';
      ctx.fillStyle = '#e2e8ee';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad + 10, -Math.PI * 1.25, Math.PI * 0.25);
      ctx.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = -Math.PI * 1.25 + (i / 10) * Math.PI * 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (rad + 10), cy + Math.sin(a) * (rad + 10));
        ctx.lineTo(cx + Math.cos(a) * (rad + 22), cy + Math.sin(a) * (rad + 22));
        ctx.stroke();
      }
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, cx, cy + rad + 42);
      ctx.textAlign = 'left';
    };

    drawRetroDial(w * 0.64, 275, 58, 'TIME BASE A');
    drawRetroDial(w * 0.82, 275, 58, 'TIME BASE B');
    drawRetroDial(w * 0.64, 495, 42, 'TRIGGER LEVEL');
    drawRetroDial(w * 0.82, 495, 42, 'STABILITY');

    // Left ultrawide wing: Type 1A1 Dual-Trace Plug-In Unit + POWER jewel label
    ctx.strokeStyle = 'rgba(235, 240, 245, 0.55)';
    ctx.strokeRect(w * 0.04, 96, w * 0.22, 540);
    ctx.fillStyle = '#eef2f6';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText('TYPE 1A1 PLUG-IN', w * 0.06, 134);
    drawRetroDial(w * 0.15, 285, 52, 'VOLTS / CM');
    drawRetroDial(w * 0.15, 485, 40, 'VARIABLE');

    ctx.fillStyle = '#ff9680';
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('POWER', w * 0.306, 540);
    ctx.fillStyle = '#eef2f6';
    ctx.fillText('SCALE ILLUM', w * 0.306, 178);
    ctx.textAlign = 'left';
  }));
  const plateMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(23.0, 7.6)),
    track(new THREE.MeshStandardMaterial({ map: plateTex, transparent: true, roughness: 0.62, metalness: 0.14 }))
  );
  plateMesh.position.set(0, 0, -0.02);
  scene.add(plateMesh);

  // Heavy Cast-Aluminum Flanged Circular CRT Hood (thick industrial 1960s bevel!)
  const bezelGeo = track(createCrtBezelGeometry({
    shape: 'circle',
    innerRadius: 2.22,
    outerRadius: 2.66,
    depth: 0.56,
  }));
  const hoodMat = track(new THREE.MeshStandardMaterial({
    color: 0x1b1f24,
    roughness: 0.56,
    metalness: 0.34,
    envMapIntensity: 0.68,
  }));
  const bezelMesh = new THREE.Mesh(bezelGeo, hoodMat);
  bezelMesh.position.set(crtX, crtY, -0.02);
  scene.add(bezelMesh);

  // 4 Corner Hood Mounting Thumbscrews (1 draw call)
  const screwGeo = track(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 20));
  screwGeo.rotateX(Math.PI * 0.5);
  const alumMat = track(new THREE.MeshStandardMaterial({
    color: 0xd0d6de,
    roughness: 0.26,
    metalness: 0.88,
    envMapIntensity: 1.1,
  }));
  scene.add(createInstancedParts(screwGeo, alumMat, [
    { x: crtX - 1.98, y: crtY + 1.98, z: 0.45 },
    { x: crtX + 1.98, y: crtY + 1.98, z: 0.45 },
    { x: crtX - 1.98, y: crtY - 1.98, z: 0.45 },
    { x: crtX + 1.98, y: crtY - 1.98, z: 0.45 },
  ]));

  // Vintage Bakelite-and-Aluminum Slotted Pointer Knobs (1 draw call for bakelite + 1 for pointer bars)
  const knobGeo = track(createSculptedKnobGeometry({ skirtRadius: 0.62, bodyRadius: 0.46, height: 0.58 }));
  const bakeliteMat = track(new THREE.MeshStandardMaterial({
    color: 0x121010,
    roughness: 0.20,
    metalness: 0.12,
    envMapIntensity: 1.05,
  }));
  const knobs545 = [
    { x: 3.25, y: 0.80, z: -0.02, s: 1.15, rz: 0.4 },   // TIME BASE A
    { x: 7.35, y: 0.80, z: -0.02, s: 1.15, rz: -0.5 },  // TIME BASE B
    { x: 3.25, y: -1.55, z: -0.02, s: 0.85, rz: 0.2 },  // TRIGGER LEVEL
    { x: 7.35, y: -1.55, z: -0.02, s: 0.85, rz: -0.3 }, // STABILITY
    { x: -8.05, y: 0.68, z: -0.02, s: 1.05, rz: 0.6 },  // PLUG-IN VOLTS/CM
    { x: -8.05, y: -1.45, z: -0.02, s: 0.82, rz: -0.2 },// PLUG-IN VARIABLE
    { x: -4.45, y: 2.35, z: -0.02, s: 0.56, rz: 0.8 },  // SCALE ILLUM
  ];
  scene.add(createInstancedParts(knobGeo, bakeliteMat, knobs545));

  // Brushed Aluminum Slotted Pointer Bars on each Bakelite Knob
  const ptrGeo = track(new THREE.BoxGeometry(0.12, 0.82, 0.10));
  scene.add(createInstancedParts(ptrGeo, alumMat, knobs545.map((k) => ({
    x: k.x,
    y: k.y,
    z: k.z + 0.58 * k.s,
    s: k.s,
    rz: k.rz,
  }))));

  // Vintage Metallic Toggle Switches (1 draw call)
  const toggleGeo = track(createToggleSwitchGeometry());
  scene.add(createInstancedParts(toggleGeo, alumMat, [
    { x: -4.45, y: -2.52, z: -0.02, s: 1.15, rx: -0.25 }, // POWER toggle
    { x: 5.30, y: -0.35, z: -0.02, s: 1.05, rx: 0.22 },
    { x: 5.30, y: -1.55, z: -0.02, s: 1.05, rx: -0.22 },
    { x: -6.15, y: -2.42, z: -0.02, s: 1.05, rx: 0.22 },
  ]));

  // Iconic Faceted Ruby-Red Incandescent Power Jewel Lamp (> 2.2 HDR glowing ruby!)
  const jewelBezel = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.28, 0.06, 12, 24)),
    alumMat
  );
  jewelBezel.position.set(-4.45, -1.55, 0.06);
  scene.add(jewelBezel);

  const jewelGeo = track(new THREE.IcosahedronGeometry(0.24, 1));
  const jewelMat = track(new THREE.MeshStandardMaterial({
    color: 0x5c0808,
    emissive: new THREE.Color(0xff1e14),
    emissiveIntensity: 3.1,
    roughness: 0.14,
    metalness: 0.08,
  }));
  const jewelMesh = new THREE.Mesh(jewelGeo, jewelMat);
  jewelMesh.position.set(-4.45, -1.55, 0.10);
  scene.add(jewelMesh);

  const rubyLight = new THREE.PointLight(0xff2618, 1.8, 5.5, 2.0);
  rubyLight.position.set(-4.45, -1.55, 0.72);
  scene.add(rubyLight);

  // Recessed Vintage BNC Jacks (1 draw call)
  const bncGeo = track(createBncGeometry());
  scene.add(createInstancedParts(bncGeo, alumMat, [
    { x: -8.90, y: -2.75, z: -0.02, s: 1.15 },
    { x: -7.20, y: -2.75, z: -0.02, s: 1.15 },
    { x: 9.25, y: -2.55, z: -0.02, s: 1.10 },
  ]));

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: -0.70,
    targetY: 0.08,
    targetZ: 0.0,
    lookOffsetX: 0.70, // Cleanly frames 1:1 circular P7 tube + TEKTRONIX TYPE 545B + ruby power jewel + Time Base A on 4:3!
    heroHalfHeight: 3.30,
    heroHalfWidth: 4.25,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.12,
  });

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 32,
    initialTime: 2.2,
    exposure: 1.04,
    chromatic: 0.0007,
    vignette: 0.22,
    grain: 0.013,
    anamorphic: 0.22,
    anamorphicTint: 0x8cc8ff,
    bloom: { threshold: 1.38, strength: 0.40, radius: 0.32 },
    cameraConfig: { baseDist: 12.2, heroHalfWidth: 4.3, margin: 1.14, minFactor: 0.92, maxFactor: 1.42 },

    warmup(ren, steps = 54, audioData = null, opts = {}) {
      // Longer warmup so P7 560nm amber-gold long-persistence ghost trail blooms behind fresh 440nm blue-white beam!
      crtEngine.warmup(ren, Math.max(46, Math.min(steps, 64)), {
        scopeWaveTex: opts.audioTextures?.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 0.92,
        startTime: 1.6,
      });
    },

    update({ ballistics, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const b = ballistics;
      rig.update(camera, { time: b.time, aspect, yaw, pitch });
      lighting.applyStageRig(stageRig, b.energy);
      crtAssembly.setRigMode(stageRig);
      crtAssembly.update(b.time);
      // Warm incandescent filament micro-breathing on faceted ruby power jewel
      jewelMat.emissiveIntensity = 2.85 + Math.sin(b.time * 4.2) * 0.14 + b.energy * 0.45;
      rubyLight.intensity = 1.65 + b.energy * 0.45;
      return { anamorphic: 0.20 + b.dropEnergy * 0.14 };
    },

    preRender(ren, _cam, { dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
      crtEngine.step(ren, {
        scopeWaveTex: audioTextures?.scopeWaveTex,
        dt,
        time,
        energy: ballistics?.energy ?? 0.45,
        flux: ballistics?.spectralFlux ?? 0.1,
        transient: ballistics?.fastTransient ?? ballistics?.spectralFlux ?? 0,
        idleBlend: ballistics?.idleBlend ?? 0,
        decayMul: phosphorDecayMul,
        sweepPhase: time * 1.15,
      });
    },

    getBeamTexture() { return crtEngine.texture; },
    getCrtTelemetry() { return crtEngine.getTelemetry(); },
    dispose() { disposables.forEach((d) => d.dispose?.()); },
  };
}

// ============================================================================
// 5. TEKTRONIX 1720 — STUDIO BROADCAST VECTORSCOPE (P11/P31 · POLAR VECTORSCOPE)
// ============================================================================
export function buildTek1720Scene(scene, library, options = {}) {
  const renderer = options.renderer;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  scene.background = new THREE.Color(0x05070a);
  scene.fog = null;
  scene.environment = library.envRT.texture;
  addStudioBenchBackdrop(scene, track, 0x07090d);

  const lighting = createScopeStudioLighting(scene, {
    keyColor: 0xeef6ff,
    keyIntensity: 1.42,
    rimColor: 0x58c4ff,
    rimIntensity: 0.74,
    crtGlowColor: 0x24e8ff,
    crtPos: [-1.25, 0.05, 1.5],
  });

  // GPU Electron-Beam & Crisp P11 Broadcast Cyan-Blue Phosphor Engine — Polar Vectorscope
  const crtEngine = track(new CrtBeamEngine(renderer, {
    phosphor: 'P11',
    traceMode: TRACE_MODES.POLAR_VECTOR,
    tubeAspect: 1.0,
    isSoftwareGl: options.isSoftwareGl,
    hdrFloatSupported: options.hdrFloatSupported,
    beamGain: 0.62,
    beamSigma: 0.0024,
    haloSigma: 0.0115,
  }));

  // Authentic Broadcast Polar Vectorscope Graticule (360° degree compass + target boxes + phase crosshairs)
  const gratTex = track(createGraticuleTexture(renderer, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = w * 0.455;
    ctx.strokeStyle = '#68f0ff';
    ctx.fillStyle = '#68f0ff';
    ctx.lineWidth = 1.8;

    // Concentric broadcast amplitude rings (25%, 50%, 75%, 100%)
    for (const frac of [0.25, 0.50, 0.75, 0.96]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 360-degree outer precision compass ticks (every 2°, major every 10°)
    for (let deg = 0; deg < 360; deg += 2) {
      const a = (deg * Math.PI) / 180;
      const major = deg % 10 === 0;
      const rIn = R * (major ? 0.90 : 0.935);
      ctx.lineWidth = major ? 2.0 : 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * R * 0.96, cy + Math.sin(a) * R * 0.96);
      ctx.stroke();
    }

    // Phase-axis crosshairs (MONO vertical, SIDE horizontal, +L/-L 45° diagonals)
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.92, cy); ctx.lineTo(cx + R * 0.92, cy);
    ctx.moveTo(cx, cy - R * 0.92); ctx.lineTo(cx, cy + R * 0.92);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([6, 8]);
    const diag = R * 0.64;
    ctx.beginPath();
    ctx.moveTo(cx - diag, cy - diag); ctx.lineTo(cx + diag, cy + diag);
    ctx.moveTo(cx + diag, cy - diag); ctx.lineTo(cx - diag, cy + diag);
    ctx.stroke();
    ctx.restore();

    // 6 Iconic Broadcast Calibration Target Boxes (R, MG, B, CY, G, YL) with precision inner crosshairs!
    const targets = [
      { ang: -103.5, rad: 0.63, lbl: 'R' },
      { ang: -60.7,  rad: 0.59, lbl: 'MG' },
      { ang: -12.9,  rad: 0.45, lbl: 'B' },
      { ang: 76.5,   rad: 0.63, lbl: 'CY' },
      { ang: 119.3,  rad: 0.59, lbl: 'G' },
      { ang: 167.1,  rad: 0.45, lbl: 'YL' },
    ];
    ctx.font = '700 17px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tg of targets) {
      const a = (tg.ang * Math.PI) / 180;
      const tx = cx + Math.cos(a) * R * tg.rad;
      const ty = cy + Math.sin(a) * R * tg.rad;
      ctx.lineWidth = 2.0;
      ctx.strokeRect(tx - 18, ty - 18, 36, 36);
      ctx.strokeRect(tx - 8, ty - 8, 16, 16);
      ctx.fillText(tg.lbl, tx + Math.cos(a) * 32, ty + Math.sin(a) * 32);
    }

    ctx.fillText('+M / 0°', cx, cy - R * 0.80);
    ctx.fillText('-S / L', cx - R * 0.78, cy - 16);
    ctx.fillText('+S / R', cx + R * 0.78, cy - 16);
  }, { width: 1024, height: 1024 }));

  // 1:1 Perfect Circle Broadcast CRT
  const crtX = -1.25;
  const crtY = 0.05;
  const crtAssembly = track(createCrtTubeAssembly(renderer, {
    shape: 'circle',
    radius: 2.24,
    bulge: 0.28,
    beamTexture: crtEngine.texture,
    graticuleTex: gratTex,
    graticuleColor: 0x48e8ff,
    graticuleIntensity: 0.70,
    glassTint: 0x08161e,
    barrelDistortion: 0.065,
  }));
  crtAssembly.group.position.set(crtX, crtY, 0.05);
  scene.add(crtAssembly.group);

  // Matte-Slate Dual-Bay Studio Broadcast Chassis + Recessed 19-Inch Rack Ears on Ultrawide!
  const slatePbr = track(createInstrumentMetalPBR(renderer, { style: 'broadcast-slate', repeatX: 5, repeatY: 2 }));
  const chassisGeo = track(new THREE.BoxGeometry(20.6, 7.2, 2.2));
  const chassisMat = track(new THREE.MeshStandardMaterial({
    color: 0x9aa4b0,
    map: slatePbr.map,
    normalMap: slatePbr.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: slatePbr.roughnessMap,
    roughness: 0.68,
    metalness: 0.34,
    envMapIntensity: 0.48,
  }));
  const chassis = new THREE.Mesh(chassisGeo, chassisMat);
  chassis.position.set(0, 0, -1.14);
  scene.add(chassis);

  // Recessed 19-inch Broadcast Rack Mounting Ears (revealed cleanly on 21:9 / 32:9 ultrawide!)
  const earGeo = track(new THREE.BoxGeometry(1.85, 7.2, 0.35));
  const earMat = track(new THREE.MeshStandardMaterial({
    color: 0x1b1f25,
    roughness: 0.48,
    metalness: 0.58,
    envMapIntensity: 0.72,
  }));
  const earL = new THREE.Mesh(earGeo, earMat);
  earL.position.set(-11.2, 0, -0.35);
  scene.add(earL);
  const earR = new THREE.Mesh(earGeo, earMat);
  earR.position.set(11.2, 0, -0.35);
  scene.add(earR);

  // Rack mounting hex bolts (1 draw call)
  const boltGeo = track(new THREE.CylinderGeometry(0.18, 0.18, 0.16, 6));
  boltGeo.rotateX(Math.PI * 0.5);
  const steelMat = track(new THREE.MeshStandardMaterial({
    color: 0xc2cbd4,
    roughness: 0.28,
    metalness: 0.88,
    envMapIntensity: 1.05,
  }));
  scene.add(createInstancedParts(boltGeo, steelMat, [
    { x: -11.35, y: 2.55, z: -0.14 }, { x: -11.35, y: 1.25, z: -0.14 },
    { x: -11.35, y: -1.25, z: -0.14 }, { x: -11.35, y: -2.55, z: -0.14 },
    { x: 11.35, y: 2.55, z: -0.14 }, { x: 11.35, y: 1.25, z: -0.14 },
    { x: 11.35, y: -1.25, z: -0.14 }, { x: 11.35, y: -2.55, z: -0.14 },
  ]));

  // Broadcast Front Panel Silkscreen & Calibration Matrix
  const plateTex = track(createFaceplateLegendTexture(renderer, 2048, 700, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(130, 172, 202, 0.42)';
    ctx.lineWidth = 3;
    ctx.strokeRect(26, 26, w - 52, h - 52);

    // Top-right Tektronix 1720 Broadcast Vectorscope badge
    ctx.fillStyle = '#e6f0f8';
    ctx.font = '700 28px "Inter", system-ui, sans-serif';
    ctx.fillText('Tektronix  1720', w * 0.585, 82);
    ctx.fillStyle = '#60d8ff';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText('STUDIO VECTORSCOPE · PHASE / STEREO', w * 0.585, 114);

    // Pushbutton bank grid labels (positioned cleanly ABOVE each illuminated 3D keycap!)
    ctx.fillStyle = '#d4e4f2';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    const btnLabels = [
      ['CH A', 0.61, 198], ['CH B', 0.69, 198], ['A+B', 0.77, 198], ['GAIN x5', 0.86, 198],
      ['INT REF', 0.61, 312], ['EXT REF', 0.69, 312], ['CAL', 0.77, 312], ['GRAT', 0.86, 312],
    ];
    ctx.textAlign = 'center';
    for (const [lbl, fx, fy] of btnLabels) {
      ctx.fillText(lbl, w * fx, fy);
    }

    // Precision phase vernier dial ring
    const vx = w * 0.735;
    const vy = 495;
    ctx.strokeStyle = '#9ec6e0';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(vx, vy, 68, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(vx + Math.cos(a) * 68, vy + Math.sin(a) * 68);
      ctx.lineTo(vx + Math.cos(a) * 78, vy + Math.sin(a) * 78);
      ctx.stroke();
    }
    ctx.fillStyle = '#dbe8f4';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText('360° PHASE VERNIER', vx, vy + 102);

    // Left ultrawide wing: Calibration Trimmers & Loop-Through Reference Panel
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9ec6e0';
    ctx.font = '700 17px "JetBrains Mono", monospace';
    ctx.fillText('CALIBRATION & MONITOR', w * 0.05, 114);
    ctx.strokeStyle = 'rgba(130, 172, 202, 0.35)';
    ctx.strokeRect(w * 0.045, 134, w * 0.21, 470);
    ctx.fillStyle = '#c8d6e4';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('INTENSITY', w * 0.07, 252);
    ctx.fillText('FOCUS', w * 0.17, 252);
    ctx.fillText('H-POS', w * 0.07, 405);
    ctx.fillText('V-POS', w * 0.17, 405);
    ctx.fillText('LOOP-THRU IN / OUT', w * 0.07, 568);
  }));
  const plateMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(20.0, 6.8)),
    track(new THREE.MeshStandardMaterial({ map: plateTex, transparent: true, roughness: 0.52, metalness: 0.22 }))
  );
  plateMesh.position.set(0, 0, -0.02);
  scene.add(plateMesh);

  // Recessed Matte-Charcoal Broadcast Circular Bezel
  const bezelGeo = track(createCrtBezelGeometry({
    shape: 'circle',
    innerRadius: 2.21,
    outerRadius: 2.58,
    depth: 0.44,
  }));
  const bezelMesh = new THREE.Mesh(
    bezelGeo,
    track(new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.48, metalness: 0.30, envMapIntensity: 0.65 }))
  );
  bezelMesh.position.set(crtX, crtY, -0.02);
  scene.add(bezelMesh);

  // Illuminated Broadcast Pushbutton Matrix (2 instanced draw calls: dark housings + lit emerald/amber keys)
  const btnGeo = track(new THREE.BoxGeometry(0.92, 0.46, 0.26));
  const darkBtnMat = track(new THREE.MeshStandardMaterial({
    color: 0x262d36,
    roughness: 0.42,
    metalness: 0.22,
  }));
  const litEmeraldMat = track(new THREE.MeshStandardMaterial({
    color: 0x164a38,
    emissive: new THREE.Color(0x1ee08a),
    emissiveIntensity: 0.92,
    roughness: 0.28,
  }));
  const litAmberMat = track(new THREE.MeshStandardMaterial({
    color: 0x4a2c10,
    emissive: new THREE.Color(0xf09224),
    emissiveIntensity: 0.92,
    roughness: 0.28,
  }));
  scene.add(createInstancedParts(btnGeo, darkBtnMat, [
    { x: 3.78, y: 1.05, z: 0.04 },
    { x: 5.42, y: 1.05, z: 0.04 },
    { x: 7.20, y: 1.05, z: 0.04 },
    { x: 3.78, y: -0.05, z: 0.04 },
    { x: 7.20, y: -0.05, z: 0.04 },
  ]));
  const litBtnA = new THREE.Mesh(btnGeo, litEmeraldMat);
  litBtnA.position.set(2.18, 1.05, 0.06);
  scene.add(litBtnA);
  const litBtnRef = new THREE.Mesh(btnGeo, litEmeraldMat);
  litBtnRef.position.set(2.18, -0.05, 0.06);
  scene.add(litBtnRef);
  const litBtnCal = new THREE.Mesh(btnGeo, litAmberMat);
  litBtnCal.position.set(5.42, -0.05, 0.06);
  scene.add(litBtnCal);

  // Precision Broadcast Phase Vernier Knob + Left Calibration Knobs (1 draw call)
  const knobGeo = track(createSculptedKnobGeometry({ skirtRadius: 0.56, bodyRadius: 0.42, height: 0.50 }));
  const knobMat = track(new THREE.MeshStandardMaterial({
    color: 0x242a32,
    roughness: 0.36,
    metalness: 0.44,
    envMapIntensity: 0.88,
  }));
  scene.add(createInstancedParts(knobGeo, knobMat, [
    { x: 4.70, y: -1.45, z: -0.02, s: 1.22 }, // 360° Phase Vernier
    { x: -7.90, y: 1.15, z: -0.02, s: 0.68 },
    { x: -5.95, y: 1.15, z: -0.02, s: 0.68 },
    { x: -7.90, y: -0.35, z: -0.02, s: 0.68 },
    { x: -5.95, y: -0.35, z: -0.02, s: 0.68 },
  ]));

  // Loop-through Broadcast BNC Jacks (1 draw call)
  const bncGeo = track(createBncGeometry());
  scene.add(createInstancedParts(bncGeo, steelMat, [
    { x: -7.90, y: -1.85, z: -0.02, s: 1.12 },
    { x: -5.95, y: -1.85, z: -0.02, s: 1.12 },
    { x: 8.20, y: -1.85, z: -0.02, s: 1.12 },
  ]));

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: -0.45,
    targetY: crtY,
    targetZ: 0.0,
    lookOffsetX: 0.45, // Cleanly frames 1:1 circular vectorscope + Tektronix 1720 badge + lit pushbuttons on 4:3; reveals rack ears on ultrawide!
    heroHalfHeight: 3.15,
    heroHalfWidth: 4.20,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.12,
  });

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 32,
    initialTime: 2.5,
    exposure: 1.03,
    chromatic: 0.0006,
    vignette: 0.19,
    grain: 0.011,
    anamorphic: 0.19,
    anamorphicTint: 0x56e4ff,
    bloom: { threshold: 1.40, strength: 0.36, radius: 0.28 },
    cameraConfig: { baseDist: 12.2, heroHalfWidth: 4.3, margin: 1.12, minFactor: 0.92, maxFactor: 1.42 },

    warmup(ren, steps = 42, audioData = null, opts = {}) {
      crtEngine.warmup(ren, Math.min(steps, 46), {
        scopeWaveTex: opts.audioTextures?.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 1.0,
        startTime: 2.0,
      });
    },

    update({ ballistics, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const b = ballistics;
      rig.update(camera, { time: b.time, aspect, yaw, pitch });
      lighting.applyStageRig(stageRig, b.energy);
      crtAssembly.setRigMode(stageRig);
      crtAssembly.update(b.time);
      litEmeraldMat.emissiveIntensity = 0.88 + b.energy * 0.24;
      litAmberMat.emissiveIntensity = 0.85 + b.spectralFlux * 0.30;
      return { anamorphic: 0.18 + b.dropEnergy * 0.12 };
    },

    preRender(ren, _cam, { dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
      crtEngine.step(ren, {
        scopeWaveTex: audioTextures?.scopeWaveTex,
        dt,
        time,
        energy: ballistics?.energy ?? 0.45,
        flux: ballistics?.spectralFlux ?? 0.1,
        transient: ballistics?.fastTransient ?? ballistics?.spectralFlux ?? 0,
        idleBlend: ballistics?.idleBlend ?? 0,
        decayMul: phosphorDecayMul,
      });
    },

    getBeamTexture() { return crtEngine.texture; },
    getCrtTelemetry() { return crtEngine.getTelemetry(); },
    dispose() { disposables.forEach((d) => d.dispose?.()); },
  };
}
