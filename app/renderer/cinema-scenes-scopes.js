// Sonora Cinema 3D — 5 Replicated Photorealistic Reference CRT Oscilloscopes
//   1. scope-tek-2465b   — Tektronix 2465B (400 MHz Analog Lab Legend · P31 · Dual-Trace + Vector Readout)
//   2. scope-marantz-2130 — Marantz 2130 / 4400 (Golden-Era Hi-Fi Gyro-Touch Scope · P1 · X-Y Lissajous)
//   3. scope-mcintosh-mpi4 — McIntosh MPI-4 (Black-Glass Audiophile Indicator · P1 · Swept Spectrum + Phase)
//   4. scope-tek-545b    — Tektronix 545B (1960s Vacuum-Tube Dual-Phosphor Titan · P7 Blue->Amber Cascade)
//   5. scope-tek-1720    — Tektronix 1720 (Studio Broadcast Vectorscope · P11 · Polar Vectorscope)
//
// Strict Tier 3 Optical / Mechanical Precision: rock-solid bench chassis, 1:1 circular tubes locked
// mathematically from 4:3 to 32:9 @ 5K, batched hardware (5–6 total scene draws per scope), strict .dispose().

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { CinemaCameraRig } from './cinema-camera.js';
import {
  CrtBeamEngine,
  TRACE_MODES,
  createCrtTubeAssembly,
  createGraticuleTexture,
  createScopeStudioLighting,
} from './crt-beam-engine.js';
import { buildBatchedScopeChassis } from './scope-instrument-shell.js';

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

  const lighting = createScopeStudioLighting(scene, {
    keyColor: 0xf4f7ff,
    keyIntensity: 1.75,
    rimColor: 0x6ca4e8,
    rimIntensity: 0.92,
    crtGlowColor: 0x24ff94,
    crtPos: [-1.1, 0.05, 1.5],
  });

  // Dynamic beam-drawn CRT vector readout canvas (updates cleanly at ~10Hz without allocations)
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

    ctx.lineWidth = 2.5;
    ctx.strokeRect(padX, padY, gw, gh);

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

  // 3D Convex 8x10 CRT Assembly with fused edge-lit parallax graticule (2 draws)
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
    fuseGraticuleIntoPhosphor: true,
  }));
  crtAssembly.group.position.set(crtOffsetX, 0.05, 0.04);
  scene.add(crtAssembly.group);

  // Batched Tektronix 2465B Chassis + Faceplate + Knobs + Micro-LEDs (4 draws -> 6 total!)
  const chassis = track(buildBatchedScopeChassis(scene, renderer, {
    id: 'scope-tek-2465b',
    wallColor: 0x070a0e,
    benchColor: 0x0b0c10,
    metalStyle: 'tek-anodized',
    metalRepeatX: 5,
    metalRepeatY: 2,
    normalScale: 0.28,
    chassisRoughness: 0.52,
    chassisMetalness: 0.44,
    cabinet: {
      width: 22.4,
      height: 7.6,
      depth: 2.2,
      x: 0,
      y: 0,
      z: -1.14,
      color: 0xb8ccd8,
      roughness: 0.52,
      metalness: 0.44,
      envIntensity: 0.55,
      normalWeight: 1.0,
    },
    feet: [
      { x: -9.0, y: -3.925, z: -0.95, width: 1.4, height: 0.25, depth: 1.65, color: 0x15181d },
      { x: 9.0, y: -3.925, z: -0.95, width: 1.4, height: 0.25, depth: 1.65, color: 0x15181d },
    ],
    bezel: {
      shape: 'rect',
      innerW: 4.98,
      innerH: 3.98,
      outerW: 5.76,
      outerH: 4.76,
      cornerRadius: 0.26,
      depth: 0.46,
      x: crtOffsetX,
      y: 0.05,
      z: -0.02,
      color: 0x161a20,
      roughness: 0.54,
      metalness: 0.18,
      envIntensity: 0.55,
      normalWeight: 0.18,
    },
    rails: [
      { x: 0, y: 3.74, z: -0.06, width: 22.3, height: 0.12, depth: 0.12, color: 0x4f6d86, roughness: 0.42, metalness: 0.55, envIntensity: 0.72 },
      { x: 0, y: -3.74, z: -0.06, width: 22.3, height: 0.12, depth: 0.12, color: 0x4f6d86, roughness: 0.42, metalness: 0.55, envIntensity: 0.72 },
    ],
    plateWidth: 21.8,
    plateHeight: 7.2,
    plateTexWidth: 2048,
    plateTexHeight: 720,
    plateZ: -0.02,
    plateNormalScale: 0.14,
    plateRoughness: 0.48,
    plateMetalness: 0.32,
    plateEnvIntensity: 0.48,
    drawFaceplate: (ctx, w, h) => {
      // Charcoal recessed control bays on right & left wings
      ctx.fillStyle = 'rgba(18, 23, 29, 0.88)';
      ctx.fillRect(0, 0, w, h);

      // Tek blue-gray perimeter frame bands with generous safe-zone inset
      ctx.strokeStyle = '#4f6d86';
      ctx.lineWidth = 10;
      ctx.strokeRect(22, 22, w - 44, h - 44);

      // Top-right iconic Tektronix 2465B badge strip (clear of CRT bezel edge at ~0.579)
      ctx.fillStyle = '#334d64';
      ctx.fillRect(w * 0.592, 40, w * 0.372, 50);
      ctx.fillStyle = '#e8f1f8';
      ctx.font = '700 28px "Inter", system-ui, sans-serif';
      ctx.fillText('Tektronix', w * 0.606, 74);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillText('2465B · 400 MHz', w * 0.718, 73);

      // Section divider boxes cleanly padded from CRT bezel & outer edges
      const drawSectionBox = (x, y, bw, bh, title, alignCenter = false) => {
        ctx.strokeStyle = 'rgba(148, 184, 212, 0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, bw, bh);
        const pillW = title.length * 10.2 + 20;
        const pillX = alignCenter ? (x + (bw - pillW) * 0.5) : (x + 14);
        ctx.fillStyle = '#141b23';
        ctx.fillRect(pillX, y - 10, pillW, 20);
        ctx.fillStyle = '#9ec5e6';
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.textAlign = alignCenter ? 'center' : 'left';
        ctx.fillText(title, alignCenter ? (x + bw * 0.5) : (x + 24), y + 5);
        ctx.textAlign = 'left';
      };

      drawSectionBox(w * 0.590, 120, w * 0.172, 428, 'VERTICAL CH1 / CH2');
      drawSectionBox(w * 0.774, 120, w * 0.190, 252, 'A / B SWEEP SEC/DIV');
      drawSectionBox(w * 0.774, 394, w * 0.190, 154, 'TRIGGER');
      drawSectionBox(w * 0.048, 120, w * 0.238, 428, 'CRT & CALIBRATOR', true);

      // Engraved calibrated dial ticks aligned to exact knob coordinates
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
        ctx.fillText(labels, cx, cy + rad + 30);
        ctx.textAlign = 'left';
      };
      drawDialTicks(w * 0.626, 315, 48, 'CH1 VOLTS/DIV');
      drawDialTicks(w * 0.7165, 315, 48, 'CH2 VOLTS/DIV');
      drawDialTicks(w * 0.865, 264, 56, 'A/B SEC/DIV');
      drawDialTicks(w * 0.865, 484, 36, 'TRIG LEVEL');
      drawDialTicks(w * 0.110, 258, 34, 'INTENSITY');
      drawDialTicks(w * 0.220, 258, 34, 'FOCUS');
      drawDialTicks(w * 0.110, 418, 34, 'SCALE ILLUM');
      drawDialTicks(w * 0.220, 418, 34, 'READOUT');

      // Micro-LED labels
      ctx.fillStyle = '#9ec5e6';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText("TRIG'D", w * 0.826, 396);
      ctx.fillText('READY', w * 0.851, 396);
      ctx.fillText('POWER', w * 0.069, 646);

      // Bottom BNC input silkscreen labels
      ctx.fillStyle = '#dbe7f3';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText('CH 1 · 1MΩ 15pF', w * 0.626, 658);
      ctx.fillText('CH 2 · 1MΩ 15pF', w * 0.7165, 658);
      ctx.fillText('CH 3 · 0.1/0.5V', w * 0.814, 658);
      ctx.fillText('CH 4 · EXT TRIG', w * 0.906, 658);
      ctx.fillText('CALIBRATOR 0.4V', w * 0.165, 658);
      ctx.textAlign = 'left';
    },
    knobSpec: {
      skirtRadius: 0.52,
      bodyRadius: 0.38,
      height: 0.52,
      bodyColor: 0x252d36,
      bodyRoughness: 0.38,
      bodyMetalness: 0.38,
      bodyEnvIntensity: 0.85,
      capType: 'cap',
      capColor: 0xd8e0e8,
      capRoughness: 0.22,
      capMetalness: 0.90,
      capEnvIntensity: 1.15,
      capRadiusTop: 0.24,
      capRadiusBottom: 0.26,
      capHeight: 0.08,
      capZOffset: 0.51,
    },
    knobs: [
      { x: 2.75, y: 0.45, z: -0.02, s: 1.02, rz: 0.35 },
      { x: 4.72, y: 0.45, z: -0.02, s: 1.02, rz: -0.42 },
      { x: 7.95, y: 0.96, z: -0.02, s: 1.24, rz: 0.85 },
      { x: 7.95, y: -1.24, z: -0.02, s: 0.82, rz: 0.20 },
      { x: 2.75, y: 1.95, z: -0.02, s: 0.56, rz: 0.1 },
      { x: 4.72, y: 1.95, z: -0.02, s: 0.56, rz: -0.2 },
      { x: 6.55, y: 1.95, z: -0.02, s: 0.54, rz: 0.4 },
      { x: 9.25, y: 1.95, z: -0.02, s: 0.54, rz: -0.6 },
      { x: -8.50, y: 1.02, z: -0.02, s: 0.72, rz: 0.5 },
      { x: -6.10, y: 1.02, z: -0.02, s: 0.72, rz: -0.3 },
      { x: -8.50, y: -0.58, z: -0.02, s: 0.72, rz: 0.9 },
      { x: -6.10, y: -0.58, z: -0.02, s: 0.72, rz: 0.15 },
    ],
    bncs: [
      { x: 2.75, y: -2.42, z: -0.02, s: 1.15 },
      { x: 4.72, y: -2.42, z: -0.02, s: 1.15 },
      { x: 6.85, y: -2.42, z: -0.02, s: 1.15 },
      { x: 8.85, y: -2.42, z: -0.02, s: 1.15 },
      { x: -7.30, y: -2.42, z: -0.02, s: 1.05 },
    ],
    indicatorSpec: { shape: 'sphere', radius: 0.085 },
    indicators: [
      { x: 7.10, y: -0.58, z: 0.03, color: [0.18, 2.35, 1.10] }, // TRIG'D green
      { x: 7.65, y: -0.58, z: 0.03, color: [2.10, 0.72, 0.18] }, // READY amber
      { x: -9.40, y: -2.42, z: 0.03, color: [0.18, 2.25, 1.05] }, // POWER green
    ],
  }));

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: -0.55,
    targetY: 0.05,
    targetZ: 0.0,
    lookOffsetX: 0.55,
    heroHalfHeight: 3.55,
    heroHalfWidth: 4.15,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.14,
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

      const trigGain = audioTextures?.triggered ? (2.05 + b.spectralFlux * 1.35) : 0.42;
      chassis.updateIndicator(0, 0.08 * trigGain, 1.05 * trigGain, 0.50 * trigGain);
      const readyGain = 1.35 + b.energy * 0.90;
      chassis.updateIndicator(1, 1.15 * readyGain, 0.40 * readyGain, 0.10 * readyGain);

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

    for (const frac of [0.28, 0.56, 0.84, 0.98]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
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

  // 1:1 Perfect Circle CRT Tube positioned on left side of iconic Marantz blackout window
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
    fuseGraticuleIntoPhosphor: true,
  }));
  crtAssembly.group.position.set(crtX, crtY, 0.04);
  scene.add(crtAssembly.group);

  // Unified full-faceplate coordinates (upper royal-blue dial + lower champagne-gold legend strip)
  const plateW = 2048;
  const plateH = 720;
  const winX = 44;
  const winY = 75;
  const winW = plateW - 88;
  const winH = 464;
  const dialMask = {
    xMin: winX / plateW,
    xMax: (winX + winW) / plateW,
    yMin: 1 - (winY + winH) / plateH,
    yMax: 1 - winY / plateH,
  };

  // Batched Marantz 2130 Chassis + Unified Faceplate + Champagne Knobs + Gyro-Wheel (3 draws -> 5 total!)
  const chassis = track(buildBatchedScopeChassis(scene, renderer, {
    id: 'scope-marantz-2130',
    wallColor: 0x0a0807,
    benchColor: 0x0b0a09,
    metalStyle: 'brushed-gold',
    metalRepeatX: 6,
    metalRepeatY: 2,
    normalScale: 0.22,
    chassisRoughness: 0.44,
    chassisMetalness: 0.72,
    cabinet: {
      width: 24.0,
      height: 7.8,
      depth: 2.2,
      x: 0,
      y: 0,
      z: -1.16,
      color: 0xe6cf9e,
      roughness: 0.44,
      metalness: 0.72,
      envIntensity: 0.72,
      normalWeight: 1.0,
    },
    feet: [
      { x: -9.8, y: -3.975, z: -0.95, width: 1.5, height: 0.15, depth: 1.65, color: 0x161412 },
      { x: 9.8, y: -3.975, z: -0.95, width: 1.5, height: 0.15, depth: 1.65, color: 0x161412 },
    ],
    bezel: {
      shape: 'circle',
      innerRadius: 2.15,
      outerRadius: 2.48,
      depth: 0.38,
      x: crtX,
      y: crtY,
      z: -0.02,
      color: 0x121316,
      roughness: 0.32,
      metalness: 0.68,
      envIntensity: 0.95,
      normalWeight: 0.0,
    },
    rails: [
      // Recessed dial window anodized trim frame bars
      { x: 0, y: 3.04, z: -0.03, width: 22.4, height: 0.09, depth: 0.10, color: 0x181715, roughness: 0.38, metalness: 0.62, envIntensity: 0.80 },
      { x: 0, y: -1.92, z: -0.03, width: 22.4, height: 0.09, depth: 0.10, color: 0x181715, roughness: 0.38, metalness: 0.62, envIntensity: 0.80 },
      { x: -11.16, y: 0.56, z: -0.03, width: 0.12, height: 5.05, depth: 0.10, color: 0x181715, roughness: 0.38, metalness: 0.62, envIntensity: 0.80 },
      { x: 11.16, y: 0.56, z: -0.03, width: 0.12, height: 5.05, depth: 0.10, color: 0x181715, roughness: 0.38, metalness: 0.62, envIntensity: 0.80 },
    ],
    rings: [
      { x: crtX, y: crtY, z: 0.38, radius: 2.47, tube: 0.055, radialSegments: 16, tubularSegments: 72, color: 0xe6ca8c, roughness: 0.20, metalness: 0.94, envIntensity: 1.25 },
    ],
    wheels: [
      { x: 7.85, y: -2.86, z: -0.18, radius: 0.55, width: 2.3, color: 0xdec89c, roughness: 0.24, metalness: 0.88, envIntensity: 1.20, normalWeight: 0.25 },
    ],
    plateWidth: 23.2,
    plateHeight: 7.6,
    plateTexWidth: plateW,
    plateTexHeight: plateH,
    plateZ: -0.02,
    plateTransparent: true,
    plateRoughness: 0.36,
    plateMetalness: 0.24,
    plateEnvIntensity: 0.92,
    plateEmissive: 0x98d4ff,
    plateEmissiveIntensity: 1.25,
    plateEmissiveRegion: dialMask,
    plateRoughnessRegion: { ...dialMask, roughness: 0.12 },
    drawFaceplate: (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);

      // Upper satin-black dial window (opaque inside dial region only)
      ctx.fillStyle = '#07090d';
      ctx.fillRect(winX, winY, winW, winH);

      // Subtle royal-blue incandescent edge-lamp wash along right FM/AM tuning glass (clear of CRT bezel at ~0.512)
      const rightGrad = ctx.createLinearGradient(w * 0.515, 0, w * 0.955, 0);
      rightGrad.addColorStop(0, 'rgba(14, 72, 230, 0.10)');
      rightGrad.addColorStop(0.5, 'rgba(20, 118, 255, 0.24)');
      rightGrad.addColorStop(1, 'rgba(14, 72, 230, 0.14)');
      ctx.fillStyle = rightGrad;
      ctx.fillRect(w * 0.515, winY + 38, w * 0.44, winH - 76);

      // Royal-blue backlit FM / AM frequency scale fully unobstructed right of the CRT bezel
      ctx.fillStyle = '#2ea4ff';
      ctx.font = '700 23px "Inter", system-ui, sans-serif';
      ctx.fillText('FM  88  90  92  94  96  98  100  102  104  106  108 MHz', w * 0.535, winY + 178);
      ctx.fillStyle = '#5ec4ff';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText('AM  55  60  70  80  100  120  140  160 x10 kHz', w * 0.535, winY + 248);

      // Calibrated blue frequency hash scale
      ctx.strokeStyle = '#3cb4ff';
      ctx.lineWidth = 2.6;
      for (let i = 0; i <= 40; i++) {
        const x = w * 0.535 + (w * 0.405 * i) / 40;
        const th = i % 5 === 0 ? 28 : 14;
        ctx.beginPath();
        ctx.moveTo(x, winY + 206);
        ctx.lineTo(x, winY + 206 - th);
        ctx.stroke();
      }

      // Glowing Marantz Stereo / Audio / Tuning indicator lamps
      ctx.fillStyle = '#ff3838';
      ctx.font = '700 20px "Inter", system-ui, sans-serif';
      ctx.fillText('STEREO', w * 0.535, winY + 104);
      ctx.fillStyle = '#ffb844';
      ctx.fillText('AUDIO', w * 0.630, winY + 104);
      ctx.fillStyle = '#38d8ff';
      ctx.fillText('QUADRATURE · SCOPE', w * 0.720, winY + 104);

      // Subtle glowing amber tuning needle at 98.5 MHz
      ctx.strokeStyle = '#ff7228';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(w * 0.735, winY + 124);
      ctx.lineTo(w * 0.735, winY + 292);
      ctx.stroke();

      // Left ultrawide wing vintage Marantz Model 2130 insignia + signal meter (inset clear of CRT bezel)
      ctx.fillStyle = '#48b8ff';
      ctx.font = 'italic 700 38px Georgia, serif';
      ctx.fillText('marantz', w * 0.068, winY + 114);
      ctx.fillStyle = '#8ccaff';
      ctx.font = '600 16px "JetBrains Mono", monospace';
      ctx.fillText('MODEL 2130 TUNER', w * 0.068, winY + 154);
      ctx.fillText('GYRO-TOUCH SCOPE', w * 0.068, winY + 182);
      ctx.fillStyle = '#ffb844';
      ctx.fillText('SIGNAL STRENGTH', w * 0.068, winY + 266);
      ctx.strokeStyle = '#38b4ff';
      ctx.lineWidth = 3;
      ctx.strokeRect(w * 0.068, winY + 286, w * 0.145, 84);
      ctx.fillStyle = 'rgba(40, 160, 255, 0.25)';
      ctx.fillRect(w * 0.068 + 6, winY + 292, w * 0.105, 72);

      // Lower champagne-gold silkscreen legend strip (non-emissive matte dark ink over brushed gold)
      ctx.fillStyle = '#1b1610';
      ctx.font = '700 16px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      const labels = [
        ['AUDIO', 0.194],
        ['DISPLAY', 0.289],
        ['H-POS', 0.388],
        ['V-POS', 0.483],
        ['BRILLIANCE', 0.578],
        ['FOCUS', 0.677],
        ['GYRO-TOUCH TUNING', 0.838],
      ];
      for (const [txt, fx] of labels) {
        ctx.fillText(txt, w * fx, txt === 'GYRO-TOUCH TUNING' ? 568 : 576);
      }
      ctx.font = 'italic 700 30px Georgia, serif';
      ctx.textAlign = 'left';
      ctx.fillText('marantz', w * 0.048, 666);
    },
    knobSpec: {
      skirtRadius: 0.56,
      bodyRadius: 0.44,
      height: 0.54,
      bodyColor: 0xdec89c,
      bodyRoughness: 0.24,
      bodyMetalness: 0.88,
      bodyEnvIntensity: 1.20,
      capType: 'cap',
      capColor: 0xecdcb6,
      capRoughness: 0.18,
      capMetalness: 0.94,
      capEnvIntensity: 1.30,
      capRadiusTop: 0.30,
      capRadiusBottom: 0.34,
      capHeight: 0.06,
      capZOffset: 0.53,
    },
    knobs: [
      { x: -7.1, y: -2.88, z: -0.02, s: 0.82 },
      { x: -4.9, y: -2.88, z: -0.02, s: 0.82 },
      { x: -2.6, y: -2.88, z: -0.02, s: 0.76 },
      { x: -0.4, y: -2.88, z: -0.02, s: 0.76 },
      { x: 1.8, y: -2.88, z: -0.02, s: 0.82 },
      { x: 4.1, y: -2.88, z: -0.02, s: 0.82 },
    ],
  }));

  // Blue Royal Backlight Glow Light spilling softly across right tuning bay
  const blueLamp = new THREE.PointLight(0x2888ff, 2.4, 14, 2.0);
  blueLamp.position.set(5.2, 0.6, 2.2);
  scene.add(blueLamp);

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: crtX + 0.35,
    targetY: 0.05,
    targetZ: 0.0,
    lookOffsetX: 1.80,
    heroHalfHeight: 3.74,
    heroHalfWidth: 3.75,
    vFovDeg: 32,
    verticalMargin: 1.20,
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
      chassis.setPlateEmissiveIntensity((stageRig === 3 ? 1.55 : 1.25) + b.energy * 0.25);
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

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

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

  // 1:1 Perfect Circle CRT centered in McIntosh obsidian glass panel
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
    fuseGraticuleIntoPhosphor: true,
  }));
  crtAssembly.group.position.set(0, 0.36, 0.04);
  scene.add(crtAssembly.group);

  // Batched McIntosh MPI-4 Obsidian Glass + Chrome Rails/Ring + Faceplate + Knobs (3 draws -> 5 total!)
  const chassis = track(buildBatchedScopeChassis(scene, renderer, {
    id: 'scope-mcintosh-mpi4',
    wallColor: 0x050609,
    benchColor: 0x090a0d,
    metalStyle: 'black-glass',
    metalRepeatX: 3,
    metalRepeatY: 2,
    normalScale: 0.12,
    chassisRoughness: 0.06,
    chassisMetalness: 0.18,
    cabinet: {
      width: 23.6,
      height: 7.8,
      depth: 2.0,
      x: 0,
      y: 0,
      z: -1.04,
      color: 0x0a0c10,
      roughness: 0.06,
      metalness: 0.18,
      envIntensity: 1.65,
      normalWeight: 0.08,
    },
    feet: [
      { x: -9.5, y: -4.02, z: -0.92, width: 1.4, height: 0.06, depth: 1.5, color: 0x101215 },
      { x: 9.5, y: -4.02, z: -0.92, width: 1.4, height: 0.06, depth: 1.5, color: 0x101215 },
    ],
    rails: [
      // Satin chrome side endcaps + top/bottom horizontal rails
      { x: -11.85, y: 0, z: -0.96, width: 0.56, height: 7.9, depth: 2.25, color: 0xe2e6ee, roughness: 0.16, metalness: 0.95, envIntensity: 1.35 },
      { x: 11.85, y: 0, z: -0.96, width: 0.56, height: 7.9, depth: 2.25, color: 0xe2e6ee, roughness: 0.16, metalness: 0.95, envIntensity: 1.35 },
      { x: 0, y: 3.88, z: -0.96, width: 24.2, height: 0.24, depth: 2.18, color: 0xe2e6ee, roughness: 0.16, metalness: 0.95, envIntensity: 1.35 },
      { x: 0, y: -3.88, z: -0.96, width: 24.2, height: 0.24, depth: 2.18, color: 0xe2e6ee, roughness: 0.16, metalness: 0.95, envIntensity: 1.35 },
    ],
    bezel: {
      shape: 'circle',
      innerRadius: 1.87,
      outerRadius: 2.13,
      depth: 0.34,
      x: 0,
      y: 0.36,
      z: -0.02,
      color: 0x101216,
      roughness: 0.24,
      metalness: 0.72,
      envIntensity: 1.0,
      normalWeight: 0.0,
    },
    rings: [
      { x: 0, y: 0.36, z: 0.35, radius: 2.12, tube: 0.05, radialSegments: 16, tubularSegments: 72, color: 0xe2e6ee, roughness: 0.16, metalness: 0.95, envIntensity: 1.35 },
    ],
    plateWidth: 22.6,
    plateHeight: 7.4,
    plateTexWidth: 2048,
    plateTexHeight: 700,
    plateZ: -0.02,
    plateTransparent: true,
    plateEmissive: 0xc8ffe0,
    plateEmissiveIntensity: 1.15,
    plateRoughness: 0.08,
    plateMetalness: 0.12,
    plateEnvIntensity: 1.10,
    drawFaceplate: (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#38f590';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('ALL SOLID STATE · AUDIO', w * 0.065, 118);
      ctx.fillStyle = 'rgba(86, 255, 158, 0.72)';
      ctx.font = '600 17px "JetBrains Mono", monospace';
      ctx.fillText('DUAL-CHANNEL PEAK MONITOR', w * 0.065, 150);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#24f580';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillText('SPECTRUM · STEREO VECTOR', w * 0.935, 118);
      ctx.fillStyle = '#ff3848';
      ctx.font = '700 20px "Inter", system-ui, sans-serif';
      ctx.fillText('POWER  ●   CALIBRATED', w * 0.935, 150);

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
        for (const [idx, txt] of ticks) {
          const ty = topY + idx * (segH + segGap) + segH - 1;
          ctx.fillStyle = idx <= 1 ? 'rgba(255, 76, 86, 0.9)' : 'rgba(110, 255, 175, 0.72)';
          ctx.fillText(txt, bx + mw * 0.5, ty);
        }

        for (let i = 0; i < segs; i++) {
          const sy = topY + i * (segH + segGap);
          ctx.fillStyle = 'rgba(22, 42, 32, 0.55)';
          ctx.fillRect(leftColX, sy, colW, segH);
          ctx.fillRect(rightColX, sy, colW, segH);

          const col = i < 2 ? '#ff3848' : (i < 5 ? '#ffb838' : '#24f080');
          ctx.fillStyle = col;
          if (i >= 3) ctx.fillRect(leftColX + 1.5, sy + 1, colW - 3, segH - 2);
          if (i >= 2) ctx.fillRect(rightColX + 1.5, sy + 1, colW - 3, segH - 2);
        }

        ctx.fillStyle = 'rgba(120, 255, 185, 0.78)';
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.fillText('A', leftColX + colW * 0.5, my + mh - 14);
        ctx.fillText('B', rightColX + colW * 0.5, my + mh - 14);
      };
      drawSideMeter(w * 0.068, 'LEFT CHANNEL dB');
      drawSideMeter(w * 0.841, 'RIGHT CHANNEL dB');

      // Single centered top backlit McIntosh MPI-4 emblem clearly above circular chrome CRT bezel
      ctx.textAlign = 'center';
      ctx.fillStyle = '#26f582';
      ctx.font = '700 32px Georgia, serif';
      ctx.fillText('McIntosh', w * 0.50, 44);
      ctx.fillStyle = '#7affb4';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText('MPI-4  MAXIMUM PERFORMANCE INDICATOR', w * 0.50, 72);

      // Bottom illuminated emerald rotary control legends
      ctx.fillStyle = '#38f590';
      ctx.font = '700 18px "Inter", system-ui, sans-serif';
      const bLabels = [
        ['INPUT', 0.14],
        ['DISPLAY', 0.25],
        ['H-GAIN', 0.36],
        ['INTENSITY', 0.50],
        ['V-GAIN', 0.64],
        ['SWEEP', 0.75],
        ['POWER', 0.86],
      ];
      for (const [lbl, fx] of bLabels) {
        ctx.fillText(lbl, w * fx, 580);
      }

      ctx.strokeStyle = 'rgba(48, 248, 136, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.05, 546);
      ctx.lineTo(w * 0.95, 546);
      ctx.stroke();
    },
    knobSpec: {
      skirtRadius: 0.54,
      bodyRadius: 0.44,
      height: 0.56,
      bodyColor: 0x16181c,
      bodyRoughness: 0.28,
      bodyMetalness: 0.45,
      bodyEnvIntensity: 0.95,
      capType: 'cap',
      capColor: 0xe2e6ee,
      capRoughness: 0.16,
      capMetalness: 0.95,
      capEnvIntensity: 1.35,
      capRadiusTop: 0.28,
      capRadiusBottom: 0.30,
      capHeight: 0.09,
      capZOffset: 0.55,
    },
    knobs: [
      { x: -8.1, y: -3.02, z: -0.02, s: 0.90 },
      { x: -5.6, y: -3.02, z: -0.02, s: 0.90 },
      { x: -3.1, y: -3.02, z: -0.02, s: 0.86 },
      { x: 0.0, y: -3.02, z: -0.02, s: 0.94 },
      { x: 3.1, y: -3.02, z: -0.02, s: 0.86 },
      { x: 5.6, y: -3.02, z: -0.02, s: 0.90 },
      { x: 8.1, y: -3.02, z: -0.02, s: 0.90 },
    ],
  }));

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: 0.0,
    targetY: 0.06,
    targetZ: 0.0,
    lookOffsetX: 0.0,
    heroHalfHeight: 3.82,
    heroHalfWidth: 3.70,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.14,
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
      chassis.setPlateEmissiveIntensity((stageRig === 3 ? 1.38 : 1.12) + b.energy * 0.16);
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

  // Vintage Tektronix 545B Red Edge-Lit Circular Graticule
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
    bulge: 0.36,
    beamTexture: crtEngine.texture,
    graticuleTex: gratTex,
    graticuleColor: 0xff3c2e,
    graticuleIntensity: 0.72,
    glassTint: 0x10141c,
    barrelDistortion: 0.095,
    fuseGraticuleIntoPhosphor: true,
  }));
  crtAssembly.group.position.set(crtX, crtY, 0.06);
  scene.add(crtAssembly.group);

  // Batched Tektronix 545B Crinkle-Enamel Mainframe + Hood + Toggles + BNCs + Bakelite Knobs + Ruby Jewel (4 draws -> 6 total!)
  const jewelX = -4.65;
  const chassis = track(buildBatchedScopeChassis(scene, renderer, {
    id: 'scope-tek-545b',
    wallColor: 0x090a0c,
    benchColor: 0x0b0c0e,
    metalStyle: 'crinkle-steel',
    metalRepeatX: 6,
    metalRepeatY: 3,
    normalScale: 0.55,
    chassisRoughness: 0.78,
    chassisMetalness: 0.22,
    cabinet: {
      width: 23.6,
      height: 8.0,
      depth: 2.4,
      x: 0,
      y: 0,
      z: -1.24,
      color: 0x2d3a46,
      roughness: 0.78,
      metalness: 0.22,
      envIntensity: 0.45,
      normalWeight: 1.0,
    },
    feet: [
      { x: -9.6, y: -4.025, z: -1.0, width: 1.5, height: 0.05, depth: 1.7, color: 0x14161a },
      { x: 9.6, y: -4.025, z: -1.0, width: 1.5, height: 0.05, depth: 1.7, color: 0x14161a },
    ],
    bezel: {
      shape: 'circle',
      innerRadius: 2.22,
      outerRadius: 2.66,
      depth: 0.56,
      x: crtX,
      y: crtY,
      z: -0.02,
      color: 0x1b1f24,
      roughness: 0.56,
      metalness: 0.34,
      envIntensity: 0.68,
      normalWeight: 0.16,
    },
    bolts: [
      { x: crtX - 1.98, y: crtY + 1.98, z: 0.45, radius: 0.14, height: 0.22, segments: 20, color: 0xd0d6de },
      { x: crtX + 1.98, y: crtY + 1.98, z: 0.45, radius: 0.14, height: 0.22, segments: 20, color: 0xd0d6de },
      { x: crtX - 1.98, y: crtY - 1.98, z: 0.45, radius: 0.14, height: 0.22, segments: 20, color: 0xd0d6de },
      { x: crtX + 1.98, y: crtY - 1.98, z: 0.45, radius: 0.14, height: 0.22, segments: 20, color: 0xd0d6de },
    ],
    rings: [
      { x: jewelX, y: -1.55, z: 0.06, radius: 0.28, tube: 0.06, radialSegments: 12, tubularSegments: 24, color: 0xd0d6de, roughness: 0.26, metalness: 0.88, envIntensity: 1.10 },
    ],
    toggles: [
      { x: jewelX, y: -2.52, z: -0.02, s: 1.15, rx: -0.25, color: 0xd0d6de },
      { x: 5.30, y: -0.35, z: -0.02, s: 1.05, rx: 0.22, color: 0xd0d6de },
      { x: 5.30, y: -1.55, z: -0.02, s: 1.05, rx: -0.22, color: 0xd0d6de },
      { x: -6.15, y: -2.42, z: -0.02, s: 1.05, rx: 0.22, color: 0xd0d6de },
    ],
    bncs: [
      { x: -8.90, y: -2.75, z: -0.02, s: 1.15, color: 0xd0d6de },
      { x: -7.20, y: -2.75, z: -0.02, s: 1.15, color: 0xd0d6de },
      { x: 9.25, y: -2.55, z: -0.02, s: 1.10, color: 0xd0d6de },
    ],
    plateWidth: 23.0,
    plateHeight: 7.6,
    plateTexWidth: 2048,
    plateTexHeight: 700,
    plateZ: -0.02,
    plateTransparent: true,
    plateRoughness: 0.62,
    plateMetalness: 0.14,
    plateEnvIntensity: 0.42,
    drawFaceplate: (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(235, 240, 245, 0.72)';
      ctx.lineWidth = 3;
      ctx.strokeRect(28, 28, w - 56, h - 56);

      ctx.fillStyle = '#eef2f6';
      ctx.font = '700 32px "Inter", system-ui, sans-serif';
      ctx.fillText('TEKTRONIX', w * 0.58, 84);
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillStyle = '#c8d6e2';
      ctx.fillText('TYPE 545B OSCILLOSCOPE · P7 CASCADE', w * 0.58, 118);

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

      drawRetroDial(w * 0.641, 276, 58, 'TIME BASE A');
      drawRetroDial(w * 0.820, 276, 58, 'TIME BASE B');
      drawRetroDial(w * 0.641, 493, 42, 'TRIGGER LEVEL');
      drawRetroDial(w * 0.820, 493, 42, 'STABILITY');

      // Left ultrawide wing: Type 1A1 Dual-Trace Plug-In Unit + POWER jewel label
      ctx.strokeStyle = 'rgba(235, 240, 245, 0.55)';
      ctx.strokeRect(w * 0.04, 96, w * 0.215, 540);
      ctx.fillStyle = '#eef2f6';
      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.fillText('TYPE 1A1 PLUG-IN', w * 0.058, 134);
      drawRetroDial(w * 0.150, 287, 52, 'VOLTS / CM');
      drawRetroDial(w * 0.150, 484, 40, 'VARIABLE');

      ctx.fillStyle = '#ff9680';
      ctx.font = '700 16px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('POWER', w * 0.298, 542);
      ctx.fillStyle = '#eef2f6';
      ctx.fillText('SCALE ILLUM', w * 0.298, 180);
      ctx.textAlign = 'left';
    },
    knobSpec: {
      skirtRadius: 0.62,
      bodyRadius: 0.46,
      height: 0.58,
      bodyColor: 0x121010,
      bodyRoughness: 0.20,
      bodyMetalness: 0.12,
      bodyEnvIntensity: 1.05,
      capType: 'pointer',
      capColor: 0xd0d6de,
      capRoughness: 0.26,
      capMetalness: 0.88,
      capEnvIntensity: 1.10,
      pointerWidth: 0.12,
      pointerLength: 0.82,
      pointerHeight: 0.10,
      pointerZOffset: 0.58,
    },
    knobs: [
      { x: 3.25, y: 0.80, z: -0.02, s: 1.15, rz: 0.4 },
      { x: 7.35, y: 0.80, z: -0.02, s: 1.15, rz: -0.5 },
      { x: 3.25, y: -1.55, z: -0.02, s: 0.85, rz: 0.2 },
      { x: 7.35, y: -1.55, z: -0.02, s: 0.85, rz: -0.3 },
      { x: -8.05, y: 0.68, z: -0.02, s: 1.05, rz: 0.6 },
      { x: -8.05, y: -1.45, z: -0.02, s: 0.82, rz: -0.2 },
      { x: jewelX, y: 2.35, z: -0.02, s: 0.56, rz: 0.8 },
    ],
    indicatorSpec: { shape: 'jewel', radius: 0.24, detail: 1 },
    indicators: [
      { x: jewelX, y: -1.55, z: 0.10, color: [3.10, 0.36, 0.24] },
    ],
  }));

  const rubyLight = new THREE.PointLight(0xff2618, 1.8, 5.5, 2.0);
  rubyLight.position.set(jewelX, -1.55, 0.72);
  scene.add(rubyLight);

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: -0.70,
    targetY: 0.08,
    targetZ: 0.0,
    lookOffsetX: 0.70,
    heroHalfHeight: 3.76,
    heroHalfWidth: 4.25,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.14,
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
      const pulse = 2.85 + Math.sin(b.time * 4.2) * 0.14 + b.energy * 0.45;
      chassis.updateIndicator(0, pulse, pulse * 0.115, pulse * 0.075);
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
// 5. TEKTRONIX 1720 — STUDIO BROADCAST VECTORSCOPE (P11 · POLAR VECTORSCOPE)
// ============================================================================
export function buildTek1720Scene(scene, library, options = {}) {
  const renderer = options.renderer;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  scene.background = new THREE.Color(0x05070a);
  scene.fog = null;
  scene.environment = library.envRT.texture;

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

  // Authentic Broadcast Polar Vectorscope Graticule
  const gratTex = track(createGraticuleTexture(renderer, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = w * 0.455;
    ctx.strokeStyle = '#68f0ff';
    ctx.fillStyle = '#68f0ff';
    ctx.lineWidth = 1.8;

    for (const frac of [0.25, 0.50, 0.75, 0.96]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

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

    const targets = [
      { ang: -103.5, rad: 0.63, lbl: 'R' },
      { ang: -60.7, rad: 0.59, lbl: 'MG' },
      { ang: -12.9, rad: 0.45, lbl: 'B' },
      { ang: 76.5, rad: 0.63, lbl: 'CY' },
      { ang: 119.3, rad: 0.59, lbl: 'G' },
      { ang: 167.1, rad: 0.45, lbl: 'YL' },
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
    fuseGraticuleIntoPhosphor: true,
  }));
  crtAssembly.group.position.set(crtX, crtY, 0.05);
  scene.add(crtAssembly.group);

  // Batched Tektronix 1720 Broadcast Rackmount Chassis + Rack Ears + Handles + Bolts + Buttons + Knobs + Lit Keys (4 draws -> 6 total!)
  const chassis = track(buildBatchedScopeChassis(scene, renderer, {
    id: 'scope-tek-1720',
    wallColor: 0x07090d,
    benchColor: 0x0a0c10,
    metalStyle: 'broadcast-slate',
    metalRepeatX: 5,
    metalRepeatY: 2,
    normalScale: 0.24,
    chassisRoughness: 0.68,
    chassisMetalness: 0.34,
    cabinet: {
      width: 20.6,
      height: 7.2,
      depth: 2.2,
      x: 0,
      y: 0,
      z: -1.14,
      color: 0x252f3a,
      roughness: 0.68,
      metalness: 0.34,
      envIntensity: 0.48,
      normalWeight: 1.0,
    },
    feet: [
      { x: -8.2, y: -3.825, z: -0.95, width: 1.4, height: 0.45, depth: 1.6, color: 0x15181d },
      { x: 8.2, y: -3.825, z: -0.95, width: 1.4, height: 0.45, depth: 1.6, color: 0x15181d },
    ],
    rackEars: [
      { x: -11.2, y: 0, z: -0.35, width: 1.85, height: 7.2, depth: 0.35, color: 0x1b1f25, roughness: 0.48, metalness: 0.58, envIntensity: 0.72 },
      { x: 11.2, y: 0, z: -0.35, width: 1.85, height: 7.2, depth: 0.35, color: 0x1b1f25, roughness: 0.48, metalness: 0.58, envIntensity: 0.72 },
    ],
    handles: [
      { x: -10.58, y: 0, z: -0.18, height: 4.6, depth: 0.62, side: -1, color: 0xc2cbd4 },
      { x: 10.58, y: 0, z: -0.18, height: 4.6, depth: 0.62, side: 1, color: 0xc2cbd4 },
    ],
    bolts: [
      { x: -11.35, y: 2.55, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: -11.35, y: 1.25, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: -11.35, y: -1.25, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: -11.35, y: -2.55, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: 11.35, y: 2.55, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: 11.35, y: 1.25, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: 11.35, y: -1.25, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
      { x: 11.35, y: -2.55, z: -0.14, radius: 0.18, height: 0.16, segments: 6, color: 0xc2cbd4 },
    ],
    bezel: {
      shape: 'circle',
      innerRadius: 2.21,
      outerRadius: 2.58,
      depth: 0.44,
      x: crtX,
      y: crtY,
      z: -0.02,
      color: 0x15181e,
      roughness: 0.48,
      metalness: 0.30,
      envIntensity: 0.65,
      normalWeight: 0.12,
    },
    buttons: [
      // Dark unlit broadcast keycaps
      { x: 3.78, y: 1.05, z: 0.04, width: 0.92, height: 0.46, depth: 0.26, color: 0x262d36 },
      { x: 5.42, y: 1.05, z: 0.04, width: 0.92, height: 0.46, depth: 0.26, color: 0x262d36 },
      { x: 7.20, y: 1.05, z: 0.04, width: 0.92, height: 0.46, depth: 0.26, color: 0x262d36 },
      { x: 3.78, y: -0.05, z: 0.04, width: 0.92, height: 0.46, depth: 0.26, color: 0x262d36 },
      { x: 7.20, y: -0.05, z: 0.04, width: 0.92, height: 0.46, depth: 0.26, color: 0x262d36 },
      // Subtle recessed dark collar bezels framing each lit keycap
      { x: 2.18, y: 1.05, z: 0.01, width: 1.04, height: 0.56, depth: 0.14, color: 0x12161c },
      { x: 2.18, y: -0.05, z: 0.01, width: 1.04, height: 0.56, depth: 0.14, color: 0x12161c },
      { x: 5.42, y: -0.05, z: 0.01, width: 1.04, height: 0.56, depth: 0.14, color: 0x12161c },
    ],
    bncs: [
      { x: -7.90, y: -1.85, z: -0.02, s: 1.12, color: 0xc2cbd4 },
      { x: -5.95, y: -1.85, z: -0.02, s: 1.12, color: 0xc2cbd4 },
      { x: 8.20, y: -1.85, z: -0.02, s: 1.12, color: 0xc2cbd4 },
    ],
    plateWidth: 20.0,
    plateHeight: 6.8,
    plateTexWidth: 2048,
    plateTexHeight: 700,
    plateZ: -0.02,
    plateTransparent: true,
    plateRoughness: 0.52,
    plateMetalness: 0.22,
    plateEnvIntensity: 0.45,
    drawFaceplate: (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(130, 172, 202, 0.42)';
      ctx.lineWidth = 3;
      ctx.strokeRect(26, 26, w - 52, h - 52);

      ctx.fillStyle = '#e6f0f8';
      ctx.font = '700 28px "Inter", system-ui, sans-serif';
      ctx.fillText('Tektronix  1720', w * 0.585, 82);
      ctx.fillStyle = '#60d8ff';
      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.fillText('STUDIO VECTORSCOPE · PHASE / STEREO', w * 0.585, 114);

      ctx.fillStyle = '#d4e4f2';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      const btnLabels = [
        ['CH A', 0.609, 198], ['CH B', 0.689, 198], ['A+B', 0.771, 198], ['GAIN x5', 0.860, 198],
        ['INT REF', 0.609, 312], ['EXT REF', 0.689, 312], ['CAL', 0.771, 312], ['GRAT', 0.860, 312],
      ];
      ctx.textAlign = 'center';
      for (const [lbl, fx, fy] of btnLabels) {
        ctx.fillText(lbl, w * fx, fy);
      }

      const vx = w * 0.735;
      const vy = 499;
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
      ctx.fillText('CALIBRATION & MONITOR', w * 0.052, 114);
      ctx.strokeStyle = 'rgba(130, 172, 202, 0.35)';
      ctx.strokeRect(w * 0.048, 134, w * 0.212, 470);
      ctx.fillStyle = '#c8d6e4';
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('INTENSITY', w * 0.105, 172);
      ctx.fillText('FOCUS', w * 0.2025, 172);
      ctx.fillText('H-POS', w * 0.105, 326);
      ctx.fillText('V-POS', w * 0.2025, 326);
      ctx.fillText('LOOP-THRU IN / OUT', w * 0.154, 578);
      ctx.textAlign = 'left';
    },
    knobSpec: {
      skirtRadius: 0.56,
      bodyRadius: 0.42,
      height: 0.50,
      bodyColor: 0x242a32,
      bodyRoughness: 0.36,
      bodyMetalness: 0.44,
      bodyEnvIntensity: 0.88,
      capType: 'cap',
      capColor: 0xc2cbd4,
      capRoughness: 0.28,
      capMetalness: 0.88,
      capEnvIntensity: 1.05,
      capRadiusTop: 0.26,
      capRadiusBottom: 0.28,
      capHeight: 0.07,
      capZOffset: 0.49,
    },
    knobs: [
      { x: 4.70, y: -1.45, z: -0.02, s: 1.22 }, // 360° Phase Vernier
      { x: -7.90, y: 1.15, z: -0.02, s: 0.68 },
      { x: -5.95, y: 1.15, z: -0.02, s: 0.68 },
      { x: -7.90, y: -0.35, z: -0.02, s: 0.68 },
      { x: -5.95, y: -0.35, z: -0.02, s: 0.68 },
    ],
    indicatorSpec: { shape: 'box', width: 0.92, height: 0.46, depth: 0.26 },
    indicators: [
      { x: 2.18, y: 1.05, z: 0.06, color: [0.08, 1.02, 0.56] }, // CH A emerald
      { x: 2.18, y: -0.05, z: 0.06, color: [0.08, 1.02, 0.56] }, // INT REF emerald
      { x: 5.42, y: -0.05, z: 0.06, color: [1.22, 0.62, 0.12] }, // CAL amber
    ],
  }));

  const rig = new CinemaCameraRig({
    mode: 'bench',
    targetX: -0.45,
    targetY: crtY,
    targetZ: 0.0,
    lookOffsetX: 0.45,
    heroHalfHeight: 3.98,
    heroHalfWidth: 4.20,
    vFovDeg: 32,
    verticalMargin: 1.18,
    horizontalMargin: 1.14,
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

      const emGain = 0.86 + b.energy * 0.26;
      chassis.updateIndicator(0, 0.08 * emGain, 1.02 * emGain, 0.56 * emGain);
      chassis.updateIndicator(1, 0.08 * emGain, 1.02 * emGain, 0.56 * emGain);
      const amGain = 0.85 + b.spectralFlux * 0.32;
      chassis.updateIndicator(2, 1.22 * amGain, 0.62 * amGain, 0.12 * amGain);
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
