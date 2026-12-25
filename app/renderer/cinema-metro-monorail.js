// ============================================================================
//  SONORA CINEMA 3D — NOCTURNAL ELEVATED URBAN MONORAIL VIADUCT (TOKYO 4K BAR)
// ============================================================================
//  Ground-up rebuild inside SonoraCinemaEngine (tier: cinema3d, physicalScaleTier: 2):
//   - ZERO GHOSTING / ZERO SMEAR BUFFERS:
//     * Zero frame-accumulation feedback textures, zero non-clearing trails, zero ghost cars
//     * Every frame clears cleanly and renders razor-sharp solid 3D architecture & trains
//   - UNMISTAKABLE ELEVATED STRADDLE-BEAM MONORAIL VIADUCT & STATION CORRIDOR:
//     * Sweeping curved double-track prestressed-concrete Alweg straddle-beam guideways
//     * Chamfered copper-steel side collector power-rail busbars, beveled insulator brackets,
//       recessed center steel maintenance catwalk grating, tubular handrails & expansion joints
//     * Deeply fluted architectural concrete T-pylons descending into the misty boulevard below
//     * Open-web beveled Warren-truss steel overhead signal gantries with HDR aspect lights
//     * Midground modern glass-and-dark-steel cantilevered transit station canopy, warm soffit
//       cove lighting, yellow-amber tactile safety strip, platform screen gates, live route-status
//       departure display, and real-time wet-platform planar reflections
//   - SLEEK 5-CAR ARTICULATED MONORAIL TRAIN (+ OPPOSING 4-CAR EXPRESS):
//     * Multi-part sculpted U-channel straddle bogie skirt wrapping the concrete beam, beveled
//       tumblehome matte-silver & dark-obsidian car body, aerodynamic raked lead cab, curved
//       panoramic windshield, twin HDR warm-white LED headlights + volumetric light cones
//     * Parallax-depth illuminated passenger cabin windows (warm 3100K interior ceiling tubes,
//       structural mullions, grab-poles & commuter seat silhouettes — zero flat yellow stickers)
//     * Pleated dark vulcanized-rubber articulated bellows flexing car-by-car along the curve
//     * Glowing ruby-crimson tail lamps on the receding opposite-track train + busbar contact glints
//   - ORGANIC DIEGETIC TRANSIT AUDIO VISUALIZATION:
//     * 48-station warm amber-crimson bass/sub-bass LED architectural light-ribs recessed into
//       camera-facing concrete viaduct fascias + 32-segment cyan-white mid/treble canopy LED bars
//     * Live station departure-board embedded harmonic spectrum telemetry
//     * Sub-bass breathing through 3D raymarched nocturnal metropolitan mist & headlamp scatter
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import {
  createPlanarReflection,
  REFLECTION_EXCLUDE_LAYER,
} from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';

export const MONORAIL_SPEC = Object.freeze({
  vFovDeg: 42,
  physicalScaleTier: 2,
  trackOffset: 2.48,
  beamWidth: 0.92,
  beamHeight: 1.56,
  inboundCarCount: 5,
  outboundCarCount: 4,
  carLength: 9.0,
  carSpacing: 9.68,
  inboundCruiseSpeed: 11.2,
  outboundCruiseSpeed: 11.6,
  cycleLength: 184.0,
  // Calibrated so literal t = 0.00s, 0.25s, 0.50s (and initial mount t = 0.0s + thumbnail t = 0.30s)
  // frame the 5-car hero inbound train at leadS = -16.8m -> -14.0m -> -11.2m while the outbound
  // express recedes from -23.5m -> -29.3m past the illuminated wet station platform!
  initialTime: 0.0,
  inboundStartS: -16.8,
  outboundStartS: -23.5,
  stationStartS: -20.0,
  stationEndS: -66.0,
  viaductLedSegments: 48,
  canopyLedSegments: 32,
  hasFeedbackBuffer: false,
  usesMotionTrailSmear: false,
});

function clampVal(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// PURE EXPORTED CURVE, KINEMATICS, AUDIO & CAMERA MATH (UNIT-TESTABLE IN NODE)
// ============================================================================

/**
 * Evaluates the sweeping Tokyo-Yurikamome-inspired elevated monorail viaduct spine at
 * longitudinal coordinate `s` (s > 0 approaches behind camera; s < 0 recedes into city).
 * Returns position, unit +s tangent (tx, tz), unit right normal (nx, nz), and Y-heading yaw.
 */
export function evalViaductCurve(s = 0) {
  const safeS = Number.isFinite(s) ? s : 0;
  // Graceful S-curve: sweeps gently left through foreground & station, then curves right into the metropolis
  const k = 0.0142;
  const x = 5.4 * Math.sin(safeS * k) + 0.00048 * safeS * safeS;
  const dxds = 5.4 * k * Math.cos(safeS * k) + 0.00096 * safeS;
  const invLen = 1.0 / Math.hypot(dxds, 1.0);
  const tx = dxds * invLen;
  const tz = invLen;
  // Right-hand lateral normal (+offset moves to viewer's right when looking toward -Z)
  const nx = tz;
  const nz = -tx;
  const yaw = Math.atan2(tx, tz);
  return { x, y: 0, z: safeS, tx, tz, nx, nz, yaw };
}

/**
 * Computes exact lateral track world position & heading for an offset along the curved viaduct.
 */
export function evalTrackPoint(s = 0, lateralOffset = 0, y = 0) {
  const c = evalViaductCurve(s);
  return {
    x: c.x + c.nx * lateralOffset,
    y,
    z: c.z + c.nz * lateralOffset,
    tx: c.tx,
    tz: c.tz,
    nx: c.nx,
    nz: c.nz,
    yaw: c.yaw,
  };
}

/**
 * Deterministic Tier 2 heavy-transit monorail kinematics along the sweeping straddle-beam curve.
 * Guarantees crisp continuous forward displacement with zero teleporting or ghosting jitter.
 */
export function computeMonorailTrainKinematics(simTime = 0, carIndex = 0, direction = 1) {
  const t = Number.isFinite(simTime) ? simTime : 0;
  const idx = Math.max(0, Math.floor(Number(carIndex) || 0));
  const dir = direction >= 0 ? 1 : -1;
  const cycle = MONORAIL_SPEC.cycleLength;

  let leadS;
  let speed;
  let trackOffset;

  if (dir > 0) {
    // Inbound Hero 5-Car Train: approaches smoothly (+s) along the left straddle-beam
    speed = MONORAIL_SPEC.inboundCruiseSpeed;
    const raw = (MONORAIL_SPEC.inboundStartS + t * speed + 136.0) % cycle;
    const wrapped = raw < 0 ? raw + cycle : raw;
    leadS = wrapped - 136.0; // Spans [-136, +48], wrapping cleanly behind camera/in deep mist
    trackOffset = -MONORAIL_SPEC.trackOffset;
  } else {
    // Outbound 4-Car Express Train: recedes smoothly (-s) along the right straddle-beam past station
    speed = MONORAIL_SPEC.outboundCruiseSpeed;
    const raw = (MONORAIL_SPEC.outboundStartS - t * speed + 162.0) % cycle;
    const wrapped = raw < 0 ? raw + cycle : raw;
    leadS = wrapped - 162.0; // Spans [-162, +22]
    trackOffset = MONORAIL_SPEC.trackOffset;
  }

  // Trailing cars sit behind index 0 along -s
  const sCar = leadS - idx * MONORAIL_SPEC.carSpacing;
  const pt = evalTrackPoint(sCar, trackOffset, 0);

  return {
    s: sCar,
    leadS,
    x: pt.x,
    y: pt.y,
    z: pt.z,
    yaw: pt.yaw,
    tx: pt.tx,
    tz: pt.tz,
    nx: pt.nx,
    nz: pt.nz,
    speed,
    trackOffset,
  };
}

/**
 * Pure mapping from Tier 2 AudioBallisticsDriver state to nocturnal transit lighting & diegetic EQ drivers.
 */
export function computeMonorailAudioDrive(ballistics = {}, stageRig = 0) {
  const rig = Number(stageRig) || 0;
  const rigMul = rig === 1 ? 1.16 : rig === 2 ? 1.24 : rig === 3 ? 0.65 : 1.0;

  const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
  const high = clampVal(ballistics.high ?? 0, 0, 1.5);
  const energy = clampVal(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
  const incand = clampVal(ballistics.incandescence ?? (0.18 + subBass * 0.50 + energy * 0.32), 0, 1.5);
  const flux = clampVal(ballistics.spectralFlux ?? 0, 0, 1.5);
  const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);

  const activeWeight = clampVal(1.0 - idleBlend * 0.94, 0.06, 1.0);
  const bassPulse = clampVal((subBass * 0.64 + bass * 0.36) * activeWeight * rigMul, 0, 1.45);
  const midCascade = clampVal((mid * 0.72 + energy * 0.28) * activeWeight * rigMul, 0, 1.40);
  const highSparkle = clampVal((high * 0.75 + flux * 0.45) * activeWeight * rigMul, 0, 1.45);

  const mistGlow = clampVal((subBass * 0.62 + Math.max(0, incand - 0.18) * 0.44) * activeWeight * rigMul, 0, 1.35);
  const headlampBoost = clampVal((subBass * 0.50 + energy * 0.38) * activeWeight * rigMul, 0, 1.25);
  const sparkFlash = clampVal(Math.max(0, flux - 0.10) * 1.55 * activeWeight * rigMul, 0, 1.35);

  return {
    bassPulse,
    midCascade,
    highSparkle,
    mistGlow,
    headlampBoost,
    sparkFlash,
    activeWeight,
    rigMul,
    idleBlend,
  };
}

/**
 * Smooth ballistically damped architectural LED spectrum updater for:
 *  - viaductBuf (48 segments): warm amber-crimson bass/low-mid architectural light-ribs along concrete fascia
 *  - canopyBuf  (32 segments): crisp electric cyan-white mid/treble cascade along station canopy soffit
 */
export function updateMonorailSpectrumBands({
  viaductBuf,
  canopyBuf,
  audioData = null,
  ballistics = {},
  dt = 1 / 60,
  simTime = 0,
}) {
  const safeDt = clampVal(dt, 0.001, 0.05);
  const atk = 1.0 - Math.exp(-safeDt * 16.0);
  const rel = 1.0 - Math.exp(-safeDt * 5.4);

  const spec = audioData?.specSmooth;
  const freq = audioData?.freqMain;
  const len = spec && spec.length >= 16 ? spec.length : (freq && freq.length >= 16 ? freq.length : 0);
  const rd = (k) => (spec ? (spec[k] || 0) : ((freq[k] || 0) / 255));

  const energy = clampVal(ballistics.energy ?? 0, 0, 1.5);
  const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
  const high = clampVal(ballistics.high ?? 0, 0, 1.5);
  const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
  const activeGate = 1.0 - idleBlend * 0.92;

  let viaductMean = 0;
  for (let i = 0; i < viaductBuf.length; i++) {
    const u = i / Math.max(1, viaductBuf.length - 1);
    let rawBin = 0;
    if (len > 8) {
      const idx = Math.floor(Math.pow(u, 1.35) * (len * 0.28));
      rawBin = rd(Math.min(len - 1, idx));
    }
    const wave = 0.58 + 0.42 * Math.sin(simTime * 3.2 - i * 0.46);
    const activeVal = clampVal((rawBin * 0.52 + (subBass * 0.58 + bass * 0.42) * 0.72) * (0.64 + 0.36 * wave), 0, 1.0);
    const idleVal = 0.11 + 0.035 * Math.sin(simTime * 1.15 - i * 0.35);
    const target = clampVal(idleVal * (0.16 + 0.84 * idleBlend) + activeVal * activeGate, 0.07, 1.0);
    const prev = Number.isFinite(viaductBuf[i]) ? viaductBuf[i] : idleVal;
    const next = prev + (target - prev) * (target > prev ? atk : rel);
    viaductBuf[i] = next;
    viaductMean += next;
  }

  let canopyMean = 0;
  for (let i = 0; i < canopyBuf.length; i++) {
    const u = i / Math.max(1, canopyBuf.length - 1);
    let rawBin = 0;
    if (len > 8) {
      const idx = Math.floor((0.16 + Math.pow(u, 1.25) * 0.56) * (len - 1));
      rawBin = rd(Math.min(len - 1, idx));
    }
    const cascade = 0.54 + 0.46 * Math.sin(simTime * 3.8 - i * 0.52);
    const activeVal = clampVal((rawBin * 0.55 + (mid * 0.62 + high * 0.38) * 0.70) * (0.62 + 0.38 * cascade), 0, 1.0);
    const idleVal = 0.12 + 0.04 * Math.cos(simTime * 1.25 - i * 0.40);
    const target = clampVal(idleVal * (0.16 + 0.84 * idleBlend) + activeVal * activeGate, 0.08, 1.0);
    const prev = Number.isFinite(canopyBuf[i]) ? canopyBuf[i] : idleVal;
    const next = prev + (target - prev) * (target > prev ? atk : rel);
    canopyBuf[i] = next;
    canopyMean += next;
  }

  return {
    viaductMean: viaductBuf.length ? viaductMean / viaductBuf.length : 0,
    canopyMean: canopyBuf.length ? canopyMean / canopyBuf.length : 0,
  };
}

/**
 * Bounded elevated 3/4 camera framing solver locking vertical FOV so the concrete straddle-beam
 * curve, 5-car monorail train, and cantilevered station canopy read heroically at 4:3 (1600x1200)
 * and expand naturally into the flanking midnight metropolis across 21:9 & 32:9 (5120x1440).
 */
export function computeMonorailCameraPose(yaw = 0, pitch = 0, slowTime = 0, aspect = 16 / 9) {
  const safeYaw = clampVal(Number(yaw) || 0, -0.85, 0.85);
  const safePitch = clampVal(Number(pitch) || 0, -0.45, 0.45);
  const t = Number.isFinite(slowTime) ? slowTime : 0;
  const safeAspect = clampVal(Number(aspect) || 16 / 9, 0.8, 4.2);

  // Pull back slightly on 4:3 so both the 5-car train & right-side station canopy fit comfortably;
  // draw gently closer on 32:9 ultrawide while flanking Tokyo skyscrapers open panoramically!
  const narrowT = clampVal((1.60 - safeAspect) / 0.35, 0, 1);
  const ultraT = clampVal((safeAspect - 1.78) / 1.78, 0, 1);

  const swayX = Math.sin(t * 0.16) * 0.32;
  const swayY = Math.cos(t * 0.12) * 0.15;

  const camX = clampVal(5.75 + narrowT * 0.45 - ultraT * 0.48 + swayX + safeYaw * 4.2, -2.5, 11.5);
  const camY = clampVal(4.10 + narrowT * 0.22 - ultraT * 0.22 + swayY + safePitch * 2.2, 1.9, 8.6);
  const camZ = clampVal(16.0 + narrowT * 1.65 - ultraT * 1.25, 11.5, 19.2);

  const targetX = -0.85 + narrowT * 0.25 + safeYaw * 2.5;
  const targetY = 1.24 + safePitch * 1.35;
  const targetZ = -33.0;

  return { camX, camY, camZ, targetX, targetY, targetZ };
}

// ============================================================================
// PROCEDURAL PBR TEXTURES (WET CONCRETE, SKYSCRAPER FACADES, STATION SIGNAGE)
// ============================================================================

function makeCanvasTexture(width, height, drawFn, {
  srgb = true,
  maxAniso = 8,
  repeat = false,
  repeatX = 1,
  repeatY = 1,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  if (repeat || repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function createWetConcreteTextures(maxAniso = 8) {
  const rng = mulberry32(30917);
  const map = makeCanvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#434c59';
    ctx.fillRect(0, 0, w, h);

    // Fine architectural poured-concrete aggregate & weathered grain
    for (let i = 0; i < 4600; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const r = 1 + rng() * 3.2;
      const v = 50 + Math.floor(rng() * 38);
      ctx.fillStyle = `rgba(${v}, ${v + 5}, ${v + 12}, 0.20)`;
      ctx.fillRect(x, y, r, r);
    }

    // Rain runoff staining & damp vertical drainage streaks
    for (let i = 0; i < 72; i++) {
      const sx = rng() * w;
      const sw = 2 + rng() * 12;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(20, 25, 34, 0.30)');
      grad.addColorStop(0.5, 'rgba(28, 35, 46, 0.14)');
      grad.addColorStop(1, 'rgba(18, 22, 30, 0.26)');
      ctx.fillStyle = grad;
      ctx.fillRect(sx, 0, sw, h);
    }

    // Prestressed formwork panel joints & concrete tie-bolt cone recesses
    ctx.strokeStyle = 'rgba(18, 22, 30, 0.68)';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y + 1);
      ctx.lineTo(w, y + 1);
      ctx.stroke();
    }
    for (let x = 0; x < w; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x + 1, 0);
      ctx.lineTo(x + 1, h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(15, 19, 27, 0.72)';
    for (let y = 32; y < h; y += 64) {
      for (let x = 32; x < w; x += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, { srgb: true, maxAniso, repeat: true });

  // Wetness roughness map: dark wet sheen patches (roughness ~0.22) contrasted with damp concrete (~0.78)
  const rngR = mulberry32(88413);
  const roughnessMap = makeCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c2c2c2';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 48; i++) {
      const px = rngR() * w;
      const py = rngR() * h;
      const rx = 18 + rngR() * 44;
      const ry = 12 + rngR() * 34;
      const g = ctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(48, 48, 48, 0.88)');
      g.addColorStop(0.65, 'rgba(92, 92, 92, 0.45)');
      g.addColorStop(1, 'rgba(194, 194, 194, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { srgb: false, maxAniso, repeat: true });

  return { map, roughnessMap };
}

function createTokyoSkyscraperFacadeMaps(maxAniso = 8) {
  const rng = mulberry32(74191);
  const albedo = document.createElement('canvas');
  albedo.width = 512;
  albedo.height = 1024;
  const actx = albedo.getContext('2d');

  const emissive = document.createElement('canvas');
  emissive.width = 512;
  emissive.height = 1024;
  const ectx = emissive.getContext('2d');

  actx.fillStyle = '#131b2b';
  actx.fillRect(0, 0, 512, 1024);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 1024);

  const cols = 12;
  const rows = 44;
  const cw = 512 / cols;
  const rh = 1024 / rows;

  for (let r = 0; r < rows; r++) {
    const isMech = (r % 12 === 5);
    const floorOcc = isMech ? 0.02 : (0.08 + rng() * 0.28);
    const floorWarmBias = rng();

    // Horizontal dark spandrel beam between floors
    actx.fillStyle = '#090e18';
    actx.fillRect(0, r * rh, 512, 6);

    let suiteLit = false;
    let suiteCol = '#000000';
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 4;
      const wy = r * rh + 6;
      const ww = cw - 8;
      const wh = rh - 10;

      actx.fillStyle = '#1a2538';
      actx.fillRect(wx, wy, ww, wh);

      if (c % 3 === 0 || rng() < 0.45) {
        suiteLit = !isMech && rng() < floorOcc;
        const isWarm = rng() < (0.40 + floorWarmBias * 0.42);
        const lum = 0.38 + rng() * 0.62;
        if (isWarm) {
          const rr = Math.round(255 * lum);
          const gg = Math.round((190 + rng() * 42) * lum);
          const bb = Math.round((115 + rng() * 48) * lum);
          suiteCol = `rgb(${rr},${gg},${bb})`;
        } else {
          const rr = Math.round((136 + rng() * 48) * lum);
          const gg = Math.round((204 + rng() * 38) * lum);
          const bb = Math.round(255 * lum);
          suiteCol = `rgb(${rr},${gg},${bb})`;
        }
      }

      if (suiteLit) {
        actx.fillStyle = suiteCol;
        actx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ectx.fillStyle = suiteCol;
        ectx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ectx.fillStyle = 'rgba(0,0,0,0.34)';
        ectx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(2, wh * 0.25));
      }
    }
  }

  actx.fillStyle = '#0a0f19';
  for (let c = 0; c <= cols; c++) {
    actx.fillRect(c * cw - 1.5, 0, 3, 1024);
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.max(1, maxAniso);
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emissive);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = Math.max(1, maxAniso);
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function createStationDepartureBoardTexture(maxAniso = 8) {
  return makeCanvasTexture(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#060b15';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#28527a';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // Tokyo Bayside Monorail Line badge (M4)
    ctx.fillStyle = '#18a8f0';
    ctx.fillRect(28, 30, 88, 86);
    ctx.fillStyle = '#05101d';
    ctx.font = 'bold 52px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M4', 72, 74);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#eaf5ff';
    ctx.font = '700 38px "Inter", system-ui, sans-serif';
    ctx.fillText('BAYSIDE EXPRESS  ·  HANEDA / SHIBAURA', 138, 58);

    ctx.fillStyle = '#6ec8ff';
    ctx.font = '600 23px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('TRACK 1  APPROACHING  ·  5-CAR MONORAIL  ·  ON TIME', 138, 102);

    ctx.fillStyle = '#1b3552';
    ctx.fillRect(28, 134, w - 56, 3);

    ctx.fillStyle = '#ffbe55';
    ctx.font = '700 26px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('01  EXPRESS  ODAIBA-BAY    00:14', 34, 174);

    ctx.fillStyle = '#7ce2b8';
    ctx.font = '600 24px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('02  LOCAL    TENNOZU ISLE  03:40', 34, 218);
  }, { srgb: true, maxAniso });
}

function createDestinationRollsignTexture(maxAniso = 8) {
  return makeCanvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#050910';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ff9e2c';
    ctx.fillRect(8, 10, 62, 44);
    ctx.fillStyle = '#090b10';
    ctx.font = 'bold 28px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('EXP', 39, 33);
    ctx.fillStyle = '#ffe4a8';
    ctx.textAlign = 'left';
    ctx.font = '700 24px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('BAYSIDE 04', 82, 33);
  }, { srgb: true, maxAniso });
}

function createTransitPMREMEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060b18);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const addPanel = (hex, intensity, pos, scale) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(panelGeo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scale[0], scale[1], 1);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  };

  addPanel(0x3e6cb4, 1.15, [0, 14, -4], [26, 20]);
  addPanel(0xffbe74, 1.40, [14, 3, -6], [14, 8]);
  addPanel(0x40b8ff, 1.15, [-14, 2, -6], [14, 8]);
  addPanel(0xff8e48, 0.85, [0, -2, -16], [20, 8]);
  addPanel(0x94c2f0, 1.05, [4, 7, 15], [14, 10]);

  const rt = pmrem.fromScene(envScene, 0.04);
  envScene.traverse((o) => {
    if (o.isMesh) o.material.dispose();
  });
  panelGeo.dispose();
  pmrem.dispose();
  return rt;
}

// ============================================================================
// SWEPT CURVED VIADUCT & DETAILED BEVELED ARCHITECTURAL GEOMETRY BUILDERS
// (ZERO BLOCKY GAME PRIMITIVES — ALL COLUMNS, JOINTS, TRUSSES & TOWERS BEVELED)
// ============================================================================

function buildSweptTrackGeometry(profilePts, lateralOffset, sStart, sEnd, segments = 120, uScale = 0.25, vScale = 0.25) {
  const ringLen = profilePts.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  const vCoords = [0];
  for (let k = 1; k < ringLen; k++) {
    const dx = profilePts[k][0] - profilePts[k - 1][0];
    const dy = profilePts[k][1] - profilePts[k - 1][1];
    vCoords.push(vCoords[k - 1] + Math.hypot(dx, dy));
  }

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const s = sStart + (sEnd - sStart) * t;
    const pt = evalTrackPoint(s, lateralOffset, 0);
    const u = (s - sStart) * uScale;

    for (let k = 0; k < ringLen; k++) {
      const lx = profilePts[k][0];
      const ly = profilePts[k][1];
      positions.push(
        pt.x + pt.nx * lx,
        ly,
        pt.z + pt.nz * lx
      );
      uvs.push(u, vCoords[k] * vScale);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let k = 0; k < ringLen - 1; k++) {
      const a = i * ringLen + k;
      const b = (i + 1) * ringLen + k;
      const c = (i + 1) * ringLen + (k + 1);
      const d = i * ringLen + (k + 1);
      indices.push(a, c, b, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function mergeSimpleGeometries(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const pArr = g.attributes.position.array;
    const nArr = g.attributes.normal.array;
    const uArr = g.attributes.uv ? g.attributes.uv.array : null;
    pos.set(pArr, vOff * 3);
    norm.set(nArr, vOff * 3);
    if (uArr) uv.set(uArr, vOff * 2);
    const count = g.attributes.position.count;
    if (g.index) {
      const srcIdx = g.index.array;
      for (let k = 0; k < srcIdx.length; k++) {
        idx[iOff + k] = srcIdx[k] + vOff;
      }
      iOff += srcIdx.length;
    } else {
      for (let k = 0; k < count; k++) {
        idx[iOff + k] = k + vOff;
      }
      iOff += count;
    }
    vOff += count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/**
 * Helper to create a beveled prism along Z (or rotated) via ExtrudeGeometry (zero sharp un-beveled cubes).
 */
function makeBeveledBar(w, h, d, bevel = 0.025) {
  const s = new THREE.Shape();
  const hw = Math.max(0.01, w * 0.5 - bevel);
  const hh = Math.max(0.01, h * 0.5 - bevel);
  s.moveTo(-hw, -hh);
  s.lineTo(hw, -hh);
  s.lineTo(hw, hh);
  s.lineTo(-hw, hh);
  s.closePath();
  const depth = Math.max(0.02, d - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted architectural flared concrete T-pylon hammerhead cap cradling twin straddle beams.
 */
function createTPylonHammerheadGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-1.12, -2.38);
  s.lineTo(1.12, -2.38);
  s.lineTo(1.62, -1.52);
  s.lineTo(3.75, -0.76);
  s.lineTo(3.92, -0.54);
  s.lineTo(3.92, 0.0);
  s.lineTo(3.05, 0.0);
  s.lineTo(2.96, -0.08);
  s.lineTo(2.00, -0.08);
  s.lineTo(1.92, 0.0);
  s.lineTo(-1.92, 0.0);
  s.lineTo(-2.00, -0.08);
  s.lineTo(-2.96, -0.08);
  s.lineTo(-3.05, 0.0);
  s.lineTo(-3.92, 0.0);
  s.lineTo(-3.92, -0.54);
  s.lineTo(-3.75, -0.76);
  s.lineTo(-1.62, -1.52);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.78);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Chamfered architectural concrete pylon shaft with genuine recessed vertical shadow flutes!
 */
function createFlutedPylonColumnGeometry() {
  const s = new THREE.Shape();
  const wx = 1.12;
  const wz = 0.92;
  const ch = 0.24;
  // Front face (+Z) with twin recessed architectural flutes
  s.moveTo(-wx + ch, -wz);
  s.lineTo(-0.32, -wz);
  s.lineTo(-0.26, -wz + 0.11);
  s.lineTo(0.26, -wz + 0.11);
  s.lineTo(0.32, -wz);
  s.lineTo(wx - ch, -wz);
  // Right chamfer & fluted right flank (+X)
  s.lineTo(wx, -wz + ch);
  s.lineTo(wx, -0.24);
  s.lineTo(wx - 0.12, -0.18);
  s.lineTo(wx - 0.12, 0.18);
  s.lineTo(wx, 0.24);
  s.lineTo(wx, wz - ch);
  // Back face
  s.lineTo(wx - ch, wz);
  s.lineTo(0.32, wz);
  s.lineTo(0.26, wz - 0.11);
  s.lineTo(-0.26, wz - 0.11);
  s.lineTo(-0.32, wz);
  s.lineTo(-wx + ch, wz);
  // Left chamfer & fluted left flank (-X)
  s.lineTo(-wx, wz - ch);
  s.lineTo(-wx, 0.24);
  s.lineTo(-wx + 0.12, 0.18);
  s.lineTo(-wx + 0.12, -0.18);
  s.lineTo(-wx, -0.24);
  s.lineTo(-wx, -wz + ch);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 22.0,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 1,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Beveled U-collar concrete expansion-joint & bridge-bearing assembly wrapping the straddle-beam seam.
 */
function createBeveledExpansionJointGeometry() {
  const hw = MONORAIL_SPEC.beamWidth * 0.5 + 0.045;
  const bh = MONORAIL_SPEC.beamHeight + 0.03;
  const parts = [];

  // Chamfered steel expansion joint collar around beam top & flanks
  const collarL = makeBeveledBar(0.08, bh, 0.22, 0.015);
  collarL.translate(-hw, -bh * 0.5, 0);
  const collarR = makeBeveledBar(0.08, bh, 0.22, 0.015);
  collarR.translate(hw, -bh * 0.5, 0);
  const topLip = makeBeveledBar(hw * 2 + 0.06, 0.07, 0.22, 0.015);
  topLip.translate(0, 0.015, 0);

  // Stepped elastomeric bridge bearing pedestal beneath beam
  const padUpper = makeBeveledBar(1.06, 0.12, 1.32, 0.025);
  padUpper.translate(0, -bh - 0.04, 0);
  const padLower = makeBeveledBar(1.24, 0.14, 1.52, 0.03);
  padLower.translate(0, -bh - 0.15, 0);

  parts.push(collarL, collarR, topLip, padUpper, padLower);
  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Beveled ceramic/steel insulator mounting bracket clamping side power-rails to the concrete straddle-beam.
 */
function createPowerRailInsulatorBracketGeometry() {
  const parts = [];
  const basePlate = makeBeveledBar(0.05, 0.56, 0.18, 0.012);
  const topIns = makeBeveledBar(0.11, 0.11, 0.14, 0.02);
  topIns.translate(0.04, 0.17, 0);
  const botIns = makeBeveledBar(0.11, 0.11, 0.14, 0.02);
  botIns.translate(0.04, -0.17, 0);
  parts.push(basePlate, topIns, botIns);
  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Open-web beveled H-flange steel gantry column with angled structural knee-brace (zero plain BoxGeometry).
 */
function createBeveledGantryColumnGeometry() {
  const parts = [];
  const frontFlange = makeBeveledBar(0.32, 7.1, 0.09, 0.018);
  frontFlange.translate(0, 2.55, 0.15);
  const rearFlange = makeBeveledBar(0.32, 7.1, 0.09, 0.018);
  rearFlange.translate(0, 2.55, -0.15);
  const webCore = makeBeveledBar(0.12, 7.0, 0.26, 0.014);
  webCore.translate(0, 2.55, 0);
  const baseShoe = makeBeveledBar(0.56, 0.28, 0.58, 0.03);
  baseShoe.translate(0, -0.92, 0);
  parts.push(frontFlange, rearFlange, webCore, baseShoe);
  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Open-web beveled Warren space-truss overhead railway signal gantry crossbeam (zero solid blocky bar!).
 */
function createBeveledSignalGantryTrussGeometry() {
  const span = 9.3;
  const height = 0.68;
  const parts = [];

  // Upper & lower horizontal beveled steel chords (front & back)
  for (const zOff of [-0.16, 0.16]) {
    const topChord = makeBeveledBar(span, 0.11, 0.11, 0.02);
    topChord.translate(0, height * 0.5, zOff);
    const botChord = makeBeveledBar(span, 0.11, 0.11, 0.02);
    botChord.translate(0, -height * 0.5, zOff);
    parts.push(topChord, botChord);
  }

  // Cross-ties & open diagonal Warren web struts across the 9.3m span
  const bays = 10;
  const bayW = (span - 0.5) / bays;
  const diagLen = Math.hypot(bayW, height);
  const diagAng = Math.atan2(height, bayW);

  for (let i = 0; i <= bays; i++) {
    const x0 = -span * 0.5 + 0.25 + i * bayW;
    const tieTop = makeBeveledBar(0.09, 0.09, 0.34, 0.015);
    tieTop.translate(x0, height * 0.5, 0);
    const tieBot = makeBeveledBar(0.09, 0.09, 0.34, 0.015);
    tieBot.translate(x0, -height * 0.5, 0);
    parts.push(tieTop, tieBot);

    if (i < bays) {
      const xm = x0 + bayW * 0.5;
      const sign = i % 2 === 0 ? 1 : -1;
      for (const zOff of [-0.16, 0.16]) {
        const strut = makeBeveledBar(diagLen, 0.075, 0.075, 0.012);
        strut.rotateZ(sign * diagAng);
        strut.translate(xm, 0, zOff);
        parts.push(strut);
      }
    }
  }

  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Beveled railway signal head housing with sun-hood visor over the HDR aspect lamp.
 */
function createBeveledSignalHousingGeometry() {
  const parts = [];
  const body = makeBeveledBar(0.42, 0.96, 0.28, 0.03);
  const hoodTop = makeBeveledBar(0.32, 0.06, 0.28, 0.012);
  hoodTop.translate(0, 0.30, 0.18);
  const hoodBot = makeBeveledBar(0.32, 0.06, 0.24, 0.012);
  hoodBot.translate(0, -0.10, 0.16);
  parts.push(body, hoodTop, hoodBot);
  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Sculpted cantilevered gull-wing dark-steel station canopy structural rib in viaduct-centerline coordinates!
 * Column plants solidly on rear station platform (x = +7.9..+8.45m), curving up and cantilevering cleanly
 * out to x = +1.42m at y = 5.92m directly over the outbound monorail track!
 */
function createStationCanopyRibGeometry() {
  const s = new THREE.Shape();
  s.moveTo(7.85, 0.24);
  s.lineTo(8.52, 0.24);
  s.lineTo(8.78, 4.92);
  s.lineTo(9.45, 5.20);
  s.lineTo(9.45, 5.42);
  s.lineTo(8.35, 5.48);
  s.lineTo(4.60, 5.88);
  s.lineTo(1.42, 6.14); // Outer wing tip overhanging the outbound track!
  s.lineTo(1.42, 5.88);
  s.lineTo(4.65, 5.56);
  s.lineTo(7.72, 5.05);
  s.lineTo(7.92, 4.48);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.32,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.16);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Beveled half-height platform screen gate frame (pillars + top safety rail).
 */
function createBeveledPlatformGateFrameGeometry() {
  const parts = [];
  const postL = makeBeveledBar(0.14, 1.28, 0.22, 0.02);
  postL.translate(0, 0, -1.48);
  const postR = makeBeveledBar(0.14, 1.28, 0.22, 0.02);
  postR.translate(0, 0, 1.48);
  const topRail = makeBeveledBar(0.16, 0.14, 3.16, 0.025);
  topRail.translate(0, 0.58, 0);
  const kickRail = makeBeveledBar(0.14, 0.18, 3.16, 0.02);
  kickRail.translate(0, -0.54, 0);
  parts.push(postL, postR, topRail, kickRail);
  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Beveled hexagonal tumblehome monorail car body (authentic Tokyo Monorail 10000-series / Yurikamome profile).
 */
function createMonorailCarBodyGeometry(length = 9.0) {
  const s = new THREE.Shape();
  s.moveTo(-1.26, 0.24);
  s.lineTo(1.26, 0.24);
  s.lineTo(1.34, 0.86);
  s.lineTo(1.30, 2.20);
  s.lineTo(1.06, 2.68);
  s.lineTo(0.62, 2.84);
  s.lineTo(-0.62, 2.84);
  s.lineTo(-1.06, 2.68);
  s.lineTo(-1.30, 2.20);
  s.lineTo(-1.34, 0.86);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Inverted U-channel lower bogie straddle skirt wrapping cleanly down BOTH flanks of the 0.92m concrete beam!
 */
function createStraddleBogieSkirtGeometry(length = 8.92) {
  const s = new THREE.Shape();
  s.moveTo(-1.32, 0.28);
  s.lineTo(1.32, 0.28);
  s.lineTo(1.28, -0.78);
  s.lineTo(1.12, -0.96);
  s.lineTo(0.55, -0.96);
  s.lineTo(0.50, 0.04);
  s.lineTo(-0.50, 0.04);
  s.lineTo(-0.55, -0.96);
  s.lineTo(-1.12, -0.96);
  s.lineTo(-1.28, -0.78);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Beveled aerodynamic rooftop HVAC pod for monorail cars.
 */
function createBeveledHvacPodGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.72, 0.0);
  s.lineTo(0.72, 0.0);
  s.lineTo(0.58, 0.26);
  s.lineTo(-0.58, 0.26);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 2.32,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -1.16);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pleated dark vulcanized-rubber articulated bellows flexing between adjacent monorail cars.
 */
function createPleatedBellowsGeometry() {
  const ribs = [];
  for (let r = 0; r < 4; r++) {
    const expand = (r % 2) * 0.09;
    const s = new THREE.Shape();
    const w = 1.16 + expand * 0.5;
    s.moveTo(-w + 0.06, 0.30);
    s.lineTo(w - 0.06, 0.30);
    s.lineTo(w, 0.86);
    s.lineTo(w - 0.04, 2.16);
    s.lineTo(w * 0.78, 2.66 + expand * 0.3);
    s.lineTo(-w * 0.78, 2.66 + expand * 0.3);
    s.lineTo(-w + 0.04, 2.16);
    s.lineTo(-w, 0.86);
    s.closePath();

    const rib = new THREE.ExtrudeGeometry(s, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1,
    });
    rib.translate(0, 0, -0.32 + r * 0.18);
    rib.computeVertexNormals();
    ribs.push(rib);
  }
  const merged = mergeSimpleGeometries(ribs);
  ribs.forEach((g) => g.dispose());
  return merged;
}

/**
 * Sculpted aerodynamic raked lead-cab nose wedge + lower straddle cowling (Shinkansen / Yurikamome front!).
 * Points toward +Z from z = 0 (flush with car front at +length/2) out to z = +3.35.
 */
function createAerodynamicCabNoseGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0.0, 0.24);
  s.lineTo(2.96, 0.28);
  s.lineTo(3.36, 0.64);
  s.lineTo(3.22, 1.04);
  s.lineTo(1.92, 2.32);
  s.lineTo(0.94, 2.74);
  s.lineTo(0.0, 2.84);
  s.closePath();

  const nose = new THREE.ExtrudeGeometry(s, {
    depth: 2.52,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  nose.translate(0, 0, -1.26);
  nose.rotateY(-Math.PI * 0.5);

  const pos = nose.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const zFrac = clampVal(z / 3.42, 0, 1);
    const yTaper = y > 1.85 ? (1.0 - (y - 1.85) * 0.14) : 1.0;
    const noseTaper = (1.0 - 0.30 * zFrac * zFrac) * yTaper;
    pos.setX(i, x * noseTaper);
  }
  nose.computeVertexNormals();
  return nose;
}

/**
 * Forward U-channel straddle skirt extension beneath the aerodynamic cab nose so the lead cab
 * visibly hugs both flanks of the concrete straddle-beam!
 */
function createCabStraddleSkirtExtensionGeometry() {
  const geo = createStraddleBogieSkirtGeometry(2.55);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i); // [-1.275, +1.275]
    const zFrac = clampVal((z + 1.275) / 2.55, 0, 1);
    // Keep inner straddle clearance (> 0.50m) untouched while outer cheeks taper to match nose!
    const ax = Math.abs(x);
    const newAx = ax > 0.65 ? (0.65 + (ax - 0.65) * (1.0 - 0.35 * zFrac)) : ax;
    const newY = y < -0.2 ? y + zFrac * 0.24 : y;
    pos.setXYZ(i, Math.sign(x) * newAx, newY, z + 1.25);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved raked panoramic front windshield glass + dark-obsidian gasket bezel fitting proud on the nose wedge.
 */
function createRakedWindshieldGeometry(width = 1.74, height = 1.32) {
  const geo = new THREE.PlaneGeometry(width, height, 12, 5);
  const halfW = width * 0.5;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / halfW;
    const curveZ = -nx * nx * 0.13;
    const topTaper = 1.0 - Math.max(0, y + height * 0.5) * 0.13;
    pos.setXYZ(i, x * topTaper, y, curveZ);
  }
  geo.rotateX(-0.793);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Chamfered architectural skyscraper tower geometry (replaces unit BoxGeometry(1,1,1)!) with
 * 45-degree corner chamfers, recessed corner shadow mullions, and clean facade UV mapping.
 */
function createChamferedSkyscraperGeometry() {
  const s = new THREE.Shape();
  const h = 0.5;
  const c = 0.085;
  const r = 0.025;
  s.moveTo(-h + c, -h);
  s.lineTo(h - c, -h);
  s.lineTo(h - c + r, -h + r);
  s.lineTo(h - r, -h + c - r);
  s.lineTo(h, -h + c);
  s.lineTo(h, h - c);
  s.lineTo(h - r, h - c + r);
  s.lineTo(h - c + r, h - r);
  s.lineTo(h - c, h);
  s.lineTo(-h + c, h);
  s.lineTo(-h + c - r, h - r);
  s.lineTo(-h + r, h - c + r);
  s.lineTo(-h, h - c);
  s.lineTo(-h, -h + c);
  s.lineTo(-h + r, -h + c - r);
  s.lineTo(-h + c - r, -h + r);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -0.5, 0);
  geo.computeVertexNormals();

  // Normalize cylindrical/planar facade UVs cleanly so window bays tile upright on all 4 tower faces!
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // [-0.5, +0.5]
    const z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i));
    const nz = Math.abs(nrm.getZ(i));
    const u = (nx > nz ? z : x) + 0.5;
    const v = (y + 0.5) * 1.85;
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Stepped beveled architectural skyscraper penthouse mechanical crown + rooftop communications fin.
 */
function createBeveledTowerCrownGeometry() {
  const parts = [];
  const tier1 = makeBeveledBar(1.0, 0.55, 1.0, 0.04);
  tier1.translate(0, -0.22, 0);
  const tier2 = makeBeveledBar(0.66, 0.45, 0.66, 0.035);
  tier2.translate(0, 0.25, 0);
  const spire = makeBeveledBar(0.08, 0.65, 0.08, 0.015);
  spire.translate(0, 0.72, 0);
  parts.push(tier1, tier2, spire);
  const merged = mergeSimpleGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ============================================================================
// CUSTOM GLSL SHADERS (100% PORTABLE GLSL ES 1.00 SAFE — ZERO isnan / INVERTED smoothstep)
// ============================================================================

export const MONORAIL_SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uMistGlow;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  varying vec3 vDir;

  vec3 sanitizeRgb(vec3 c, vec3 fallback) {
    bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
    bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
    bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
    if (badR || badG || badB) return fallback;
    return clamp(c, vec3(0.0), vec3(24.0));
  }

  void main() {
    float h = clamp(vDir.y, -0.25, 1.0);
    // Authentic Tokyo nocturnal midnight-slate sky -> cool indigo-violet metropolitan mist horizon
    vec3 zenith = vec3(0.013, 0.021, 0.050);
    vec3 midSky = vec3(0.034, 0.056, 0.116);
    vec3 horizonBase = vec3(0.092, 0.124, 0.214);
    vec3 urbanWarm = vec3(0.15, 0.088, 0.072) * (0.34 + uMistGlow * 0.46);
    vec3 horizon = horizonBase + urbanWarm;

    // Keep zenith pure midnight-slate even when Color Tray tints horizon mist subtly
    vec3 accentHint = mix(vec3(1.0), mix(vec3(1.0), uTintColor * 1.15, 0.28), uTintStrength);
    horizon *= accentHint;

    vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.22, h));
    col = mix(col, zenith, smoothstep(0.20, 0.78, h));

    float cloudBand = exp(-pow((h - 0.10) * 11.0, 2.0)) * (0.14 + uMistGlow * 0.18);
    col += vec3(0.15, 0.22, 0.35) * cloudBand * accentHint;

    gl_FragColor = vec4(sanitizeRgb(col, vec3(0.014, 0.022, 0.050)), 1.0);
  }
`;

export const MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uCabinGlow;
  uniform float uTime;
  uniform vec3 uTintColor;
  uniform float uTintStrength;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;

  vec3 sanitizeRgb(vec3 c) {
    bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
    bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
    bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
    if (badR || badG || badB) return vec3(0.05);
    return clamp(c, vec3(0.0), vec3(16.0));
  }

  void main() {
    vec3 N = normalize(vWorldNorm);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

    // 5 crisp panoramic passenger windows per car side separated by dark obsidian structural mullions & twin transit doors
    float paneIdx = floor(vUv.x * 5.0);
    float px = fract(vUv.x * 5.0);
    float py = vUv.y;

    float pillarX = smoothstep(0.055, 0.095, px) * (1.0 - smoothstep(0.905, 0.945, px));
    float frameY = smoothstep(0.08, 0.14, py) * (1.0 - smoothstep(0.86, 0.92, py));
    float isDoorPane = step(0.5, paneIdx) * (1.0 - step(1.5, paneIdx)) + step(2.5, paneIdx) * (1.0 - step(3.5, paneIdx));
    float doorSeam = 1.0 - isDoorPane * (1.0 - smoothstep(0.016, 0.036, abs(px - 0.50)));
    float transomBar = 1.0 - (1.0 - isDoorPane) * (1.0 - smoothstep(0.012, 0.026, abs(py - 0.72))) * 0.65;
    float glassMask = pillarX * frameY * doorSeam;

    vec3 frameCol = vec3(0.026, 0.035, 0.054) + vec3(0.07, 0.11, 0.17) * pow(1.0 - ndv, 3.0);

    // View-angle interior cabin parallax offset (shifts overhead ceiling tubes, grab poles & seat silhouettes in 3D!)
    vec3 tangentApprox = normalize(cross(vec3(0.0, 1.0, 0.0), N + vec3(0.0001, 0.0, 0.0)));
    float viewParallaxX = dot(V, tangentApprox) * 0.24;
    float viewParallaxY = V.y * 0.18;
    vec2 iuv = vec2(px + viewParallaxX, py + viewParallaxY);

    float ceilingStrip = smoothstep(0.70, 0.94, iuv.y);
    float midWall = smoothstep(0.24, 0.74, iuv.y) * (1.0 - ceilingStrip * 0.42);
    float seatSil = 1.0 - smoothstep(0.22, 0.37, iuv.y + 0.045 * sin(iuv.x * 16.0 + paneIdx * 2.3));
    float grabPole = (1.0 - smoothstep(0.014, 0.032, abs(fract(iuv.x * 2.0 + 0.25) - 0.5))) * 0.62;

    float bayVar = 0.90 + 0.10 * sin(paneIdx * 2.7 + 1.1);

    vec3 ceilingCol = vec3(1.52, 1.34, 1.02);
    vec3 wallCol = vec3(1.02, 0.74, 0.40);
    vec3 seatCol = vec3(0.09, 0.08, 0.11);

    vec3 interior = wallCol * (0.50 + 0.50 * midWall) + ceilingCol * ceilingStrip * 0.95;
    interior = mix(interior, seatCol, seatSil * 0.78);
    interior *= (1.0 - grabPole * 0.56) * transomBar;
    interior *= bayVar * uCabinGlow;

    float fresnel = pow(1.0 - ndv, 3.0);
    vec3 glassRefl = mix(vec3(0.20, 0.38, 0.62), uTintColor * 0.50, uTintStrength * 0.45) * fresnel * 0.68;

    vec3 col = mix(frameCol, interior + glassRefl, glassMask);
    gl_FragColor = vec4(sanitizeRgb(col), 1.0);
  }
`;

export const HEADLAMP_CONE_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNorm;
  varying vec3 vView;

  void main() {
    float axialFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(0.0, 0.14, 1.0 - vUv.y) * pow(max(0.0001, vUv.y), 1.35);
    float ndv = abs(dot(normalize(vNorm), normalize(vView)));
    float softEdge = pow(clamp(ndv, 0.0, 1.0), 1.85);
    float alpha = clamp(axialFade * softEdge * uIntensity, 0.0, 0.52);
    vec3 col = clamp(uColor * alpha, vec3(0.0), vec3(12.0));
    bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
    if (bad || alpha < 0.002) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export const STATION_BOARD_SPECTRUM_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uBoardTex;
  uniform float uBands[32];
  uniform float uActivity;
  uniform float uShowSpectrum;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  varying vec2 vUv;

  float readBand(float u) {
    float idx = clamp(u, 0.0, 1.0) * 31.0;
    int i0 = int(floor(idx));
    int i1 = i0 + 1;
    if (i1 > 31) i1 = 31;
    float f = fract(idx);
    float v0 = 0.0;
    float v1 = 0.0;
    for (int i = 0; i < 32; i++) {
      if (i == i0) v0 = uBands[i];
      if (i == i1) v1 = uBands[i];
    }
    return mix(v0, v1, f);
  }

  void main() {
    vec3 texCol = texture2D(uBoardTex, vUv).rgb;
    vec3 accent = mix(vec3(0.24, 0.84, 1.0), mix(vec3(0.24, 0.84, 1.0), uTintColor * 1.15, 0.72), uTintStrength);

    float inMeterX = smoothstep(0.68, 0.69, vUv.x) * (1.0 - smoothstep(0.95, 0.96, vUv.x));
    float inMeterY = smoothstep(0.09, 0.11, vUv.y) * (1.0 - smoothstep(0.42, 0.44, vUv.y));
    float inMeter = inMeterX * inMeterY * uShowSpectrum;

    vec3 col = texCol * (1.12 + uActivity * 0.28);
    if (inMeter > 0.01) {
      float mx = clamp((vUv.x - 0.69) / 0.26, 0.0, 1.0);
      float my = clamp((vUv.y - 0.11) / 0.31, 0.0, 1.0);
      float amp = readBand(mx);
      float cellX = fract(mx * 16.0);
      float gapX = smoothstep(0.12, 0.22, cellX) * (1.0 - smoothstep(0.78, 0.88, cellX));
      float cellY = fract(my * 6.0);
      float gapY = smoothstep(0.14, 0.24, cellY) * (1.0 - smoothstep(0.76, 0.86, cellY));
      float lit = (1.0 - smoothstep(amp - 0.04, amp + 0.04, my)) * gapX * gapY;
      vec3 barCol = mix(accent, vec3(1.0, 0.76, 0.28), smoothstep(0.55, 0.95, my));
      vec3 meterBg = vec3(0.02, 0.04, 0.08);
      col = mix(col, meterBg + barCol * lit * (1.15 + uActivity * 0.45), inMeter);
    }

    col = clamp(col, vec3(0.0), vec3(16.0));
    bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
    gl_FragColor = vec4(bad ? vec3(0.0) : col, 1.0);
  }
`;

export const WET_PLATFORM_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D tReflection;
  uniform sampler2D tConcreteMap;
  uniform sampler2D tRoughMap;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uMistGlow;
  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec2 tileUv = vUv * vec2(2.2, 14.0);
    vec3 stone = texture2D(tConcreteMap, tileUv).rgb * 0.48;
    float rough = texture2D(tRoughMap, tileUv * 0.85).r;
    float wetness = clamp(1.0 - rough, 0.14, 0.90);

    vec3 V = normalize(cameraPosition - vWorldPos);
    float fresnel = 0.10 + 0.74 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.4);

    vec2 reflUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
    vec2 distort = vec2(sin(vWorldPos.z * 3.8 + vWorldPos.x * 4.5), cos(vWorldPos.z * 2.9)) * (0.0025 * (1.0 - wetness * 0.45));
    vec3 refl = texture2D(tReflection, clamp(reflUv + distort, 0.002, 0.998)).rgb;

    vec3 warmAmbient = vec3(0.19, 0.14, 0.09) * (0.68 + uMistGlow * 0.26);
    vec3 col = stone * (0.56 + warmAmbient * 2.2) + refl * fresnel * wetness * 1.15;

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    col = clamp(col, vec3(0.0), vec3(24.0));
    bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
    gl_FragColor = vec4(bad ? uFogColor : col, 1.0);
  }
`;

// ============================================================================
// MAIN SCENE BUILDER — ELEVATED METROPOLITAN MONORAIL CORRIDOR (ZERO GHOSTING)
// ============================================================================

export function buildMetroMonorailScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };

  const renderer = options.renderer || null;
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const hdrFloatSupported = Boolean(options.hdrFloatSupported ?? true);
  const isSoftwareGl = Boolean(options.isSoftwareGl ?? false);

  // Clean midnight indigo-slate atmospheric backdrop & horizon-matched fog (ZERO feedback/trail buffers!)
  const fogHex = 0x091224;
  const fogDensity = 0.0104;
  scene.background = new THREE.Color(0x060b18);
  scene.fog = new THREE.FogExp2(fogHex, fogDensity);

  const transitEnvRT = renderer ? track(createTransitPMREMEnvironment(renderer)) : null;
  scene.environment = transitEnvRT ? transitEnvRT.texture : (library?.envRT?.texture || null);

  // Shared procedural PBR textures (zero external files, zero 404s)
  const wetConcrete = createWetConcreteTextures(maxAniso);
  track(wetConcrete.map);
  track(wetConcrete.roughnessMap);

  const skyscraperMaps = createTokyoSkyscraperFacadeMaps(maxAniso);
  track(skyscraperMaps.map);
  track(skyscraperMaps.emissiveMap);

  const boardTex = track(createStationDepartureBoardTexture(maxAniso));
  const rollsignTex = track(createDestinationRollsignTexture(maxAniso));

  // ---- 1. NOCTURNAL METROPOLITAN SKY DOME ----
  const skyUniforms = {
    uMistGlow: { value: 0.25 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
  };
  const skyGeo = track(new THREE.SphereGeometry(290, 32, 20));
  const skyMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: MONORAIL_SKY_FRAGMENT_SHADER,
  }));
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'monorail-nocturnal-sky';
  skyMesh.userData.aovHideInGeoPass = true;
  scene.add(skyMesh);

  // ---- 2. SHARED ARCHITECTURAL PBR MATERIALS (VARIED ROUGHNESS / METALNESS CONTRAST) ----
  const concreteMat = track(new THREE.MeshStandardMaterial({
    color: 0xd8dfe8,
    map: wetConcrete.map,
    roughnessMap: wetConcrete.roughnessMap,
    roughness: 0.78,
    metalness: 0.10,
    ...(library?.brutalistConcrete?.normalMap
      ? { normalMap: library.brutalistConcrete.normalMap }
      : (library?.basalt?.normalMap ? { normalMap: library.basalt.normalMap } : {})),
    normalScale: new THREE.Vector2(0.22, 0.22),
    envMapIntensity: 0.80,
  }));

  const darkSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x1d2533,
    roughness: 0.36,
    metalness: 0.86,
    envMapIntensity: 1.10,
  }));

  const brushedSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x9caabd,
    roughness: 0.24,
    metalness: 0.92,
    ...(library?.brushedMetal?.roughnessMap ? { roughnessMap: library.brushedMetal.roughnessMap } : {}),
    envMapIntensity: 1.32,
  }));

  const powerRailMat = track(new THREE.MeshStandardMaterial({
    color: 0xd0a272,
    roughness: 0.20,
    metalness: 0.94,
    envMapIntensity: 1.45,
  }));

  const neopreneMat = track(new THREE.MeshStandardMaterial({
    color: 0x12161e,
    roughness: 0.88,
    metalness: 0.08,
  }));

  // ---- 3. SWEPT CURVED DOUBLE-TRACK CONCRETE STRADDLE-BEAM VIADUCT ----
  const S_START = 36.0;
  const S_END = -230.0;
  const CURVE_SEGS = 128;

  // Authentic chamfered Alweg prestressed-concrete straddle-beam profile (0.92m wide x 1.56m deep)
  const hw = MONORAIL_SPEC.beamWidth * 0.5;
  const bh = MONORAIL_SPEC.beamHeight;
  const ch = 0.095;
  const straddleProfile = [
    [-hw + ch, 0.0],
    [hw - ch, 0.0],
    [hw, -ch],
    [hw, -bh + ch],
    [hw - ch, -bh],
    [-hw + ch, -bh],
    [-hw, -bh + ch],
    [-hw, -ch],
    [-hw + ch, 0.0],
  ];

  const beamGeoL = buildSweptTrackGeometry(straddleProfile, -MONORAIL_SPEC.trackOffset, S_START, S_END, CURVE_SEGS, 0.24, 0.45);
  const beamGeoR = buildSweptTrackGeometry(straddleProfile, MONORAIL_SPEC.trackOffset, S_START, S_END, CURVE_SEGS, 0.24, 0.45);

  const ST_S0 = MONORAIL_SPEC.stationStartS; // -20
  const ST_S1 = MONORAIL_SPEC.stationEndS;   // -66
  const ST_Y = 0.24; // Flush with monorail passenger cabin floor!

  // Solid chamfered concrete station substructure girder + front/rear end-bulkhead caps merged with straddle-beams (1 draw call!)
  const platBaseProf = [
    [4.06, ST_Y - 0.02],
    [9.72, ST_Y - 0.02],
    [9.72, -1.35],
    [9.25, -1.82],
    [4.48, -1.82],
    [4.06, -0.35],
    [4.06, ST_Y - 0.02],
  ];
  const platBaseGeo = buildSweptTrackGeometry(platBaseProf, 0, ST_S0, ST_S1, 32, 0.22, 0.35);
  const endCapFront = makeBeveledBar(5.60, 2.02, 0.48, 0.04);
  const pCap0 = evalTrackPoint(ST_S0 - 0.18, 6.89, -0.80);
  endCapFront.rotateY(pCap0.yaw);
  endCapFront.translate(pCap0.x, pCap0.y, pCap0.z);
  const endCapRear = makeBeveledBar(5.60, 2.02, 0.48, 0.04);
  const pCap1 = evalTrackPoint(ST_S1 + 0.18, 6.89, -0.80);
  endCapRear.rotateY(pCap1.yaw);
  endCapRear.translate(pCap1.x, pCap1.y, pCap1.z);

  const mergedBeamsGeo = track(mergeSimpleGeometries([beamGeoL, beamGeoR, platBaseGeo, endCapFront, endCapRear]));
  [beamGeoL, beamGeoR, platBaseGeo, endCapFront, endCapRear].forEach((g) => g.dispose());
  const straddleBeamsMesh = new THREE.Mesh(mergedBeamsGeo, concreteMat);
  straddleBeamsMesh.name = 'monorail-concrete-straddle-beams';
  straddleBeamsMesh.layers.set(REFLECTION_EXCLUDE_LAYER); // Below y=0.24m reflection clip plane
  scene.add(straddleBeamsMesh);

  // Chamfered 8-point copper-steel side collector power-rail busbars mounted on BOTH flanks of each straddle-beam
  const railProf = [
    [-0.032, 0.052],
    [0.022, 0.052],
    [0.042, 0.032],
    [0.042, -0.032],
    [0.022, -0.052],
    [-0.032, -0.052],
    [-0.042, -0.032],
    [-0.042, 0.032],
    [-0.032, 0.052],
  ];
  const makeBusbar = (trackOff, sideSign, yPos) => {
    const prof = railProf.map(([px, py]) => [px * sideSign + sideSign * (hw + 0.052), py + yPos]);
    return buildSweptTrackGeometry(prof, trackOff, S_START, S_END, 104, 0.25, 1.0);
  };
  const busGeos = [
    makeBusbar(-MONORAIL_SPEC.trackOffset, 1, -0.44),
    makeBusbar(-MONORAIL_SPEC.trackOffset, 1, -0.78),
    makeBusbar(-MONORAIL_SPEC.trackOffset, -1, -0.44),
    makeBusbar(MONORAIL_SPEC.trackOffset, -1, -0.44),
    makeBusbar(MONORAIL_SPEC.trackOffset, -1, -0.78),
    makeBusbar(MONORAIL_SPEC.trackOffset, 1, -0.44),
    makeBusbar(MONORAIL_SPEC.trackOffset, 1, -0.78),
  ];
  const mergedBusGeo = track(mergeSimpleGeometries(busGeos));
  busGeos.forEach((g) => g.dispose());
  const busbarsMesh = new THREE.Mesh(mergedBusGeo, powerRailMat);
  busbarsMesh.name = 'monorail-side-power-rails';
  busbarsMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(busbarsMesh);

  // Beveled ceramic/steel power-rail insulator brackets spaced cleanly along camera-facing beam flanks
  const _mat = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scl = new THREE.Vector3(1, 1, 1);
  const _euler = new THREE.Euler();

  const bracketStepCount = 54;
  const bracketGeo = track(createPowerRailInsulatorBracketGeometry());
  const railBrackets = new THREE.InstancedMesh(bracketGeo, darkSteelMat, bracketStepCount * 2);
  railBrackets.name = 'monorail-power-rail-brackets';
  railBrackets.layers.set(REFLECTION_EXCLUDE_LAYER);
  for (let i = 0; i < bracketStepCount; i++) {
    const bs = 28.0 - i * 4.2;
    const c = evalViaductCurve(bs);
    _euler.set(0, c.yaw, 0);
    _quat.setFromEuler(_euler);

    const pL = evalTrackPoint(bs, -MONORAIL_SPEC.trackOffset + hw + 0.02, -0.61);
    _pos.set(pL.x, pL.y, pL.z);
    _mat.compose(_pos, _quat, _scl);
    railBrackets.setMatrixAt(i * 2, _mat);

    const pR = evalTrackPoint(bs, MONORAIL_SPEC.trackOffset + hw + 0.02, -0.61);
    _pos.set(pR.x, pR.y, pR.z);
    _mat.compose(_pos, _quat, _scl);
    railBrackets.setMatrixAt(i * 2 + 1, _mat);
  }
  railBrackets.instanceMatrix.needsUpdate = true;
  railBrackets.computeBoundingSphere();
  scene.add(railBrackets);

  // Recessed central emergency maintenance catwalk & chamfered tubular safety handrails between twin beams
  const catwalkProf = [
    [-1.42, -0.84],
    [1.42, -0.84],
    [1.48, -0.90],
    [1.42, -0.98],
    [-1.42, -0.98],
    [-1.48, -0.90],
    [-1.42, -0.84],
  ];
  const catwalkGeo = track(buildSweptTrackGeometry(catwalkProf, 0, S_START, S_END, 96, 0.4, 0.8));
  const catwalkMesh = new THREE.Mesh(catwalkGeo, darkSteelMat);
  catwalkMesh.name = 'monorail-maintenance-catwalk';
  catwalkMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(catwalkMesh);

  const railPipeProf = [
    [-0.022, 0.028],
    [0.022, 0.028],
    [0.028, 0.0],
    [0.022, -0.028],
    [-0.022, -0.028],
    [-0.028, 0.0],
    [-0.022, 0.028],
  ];
  const handrailGeos = [
    buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px - 1.36, py - 0.16]), 0, S_START, S_END, 88, 0.2, 1.0),
    buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px + 1.36, py - 0.16]), 0, S_START, S_END, 88, 0.2, 1.0),
    buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px - 1.36, py - 0.48]), 0, S_START, S_END, 88, 0.2, 1.0),
    buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px + 1.36, py - 0.48]), 0, S_START, S_END, 88, 0.2, 1.0),
  ];
  const mergedHandrailsGeo = track(mergeSimpleGeometries(handrailGeos));
  handrailGeos.forEach((g) => g.dispose());
  const handrailsMesh = new THREE.Mesh(mergedHandrailsGeo, brushedSteelMat);
  handrailsMesh.name = 'monorail-catwalk-handrails';
  handrailsMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(handrailsMesh);

  // ---- 4. FLUTED CONCRETE T-PYLONS, BEVELED EXPANSION JOINTS & OPEN-WEB SIGNAL GANTRIES ----
  const pylonCount = 20;
  const stPierCount = 4;
  const hammerheadGeo = track(createTPylonHammerheadGeometry());
  const columnGeo = track(createFlutedPylonColumnGeometry());
  const expansionJointGeo = track(createBeveledExpansionJointGeometry());

  const pylonCaps = new THREE.InstancedMesh(hammerheadGeo, concreteMat, pylonCount);
  const pylonCols = new THREE.InstancedMesh(columnGeo, concreteMat, pylonCount + stPierCount);
  const expansionJoints = new THREE.InstancedMesh(expansionJointGeo, neopreneMat, pylonCount * 2);
  pylonCaps.name = 'monorail-t-pylon-caps';
  pylonCols.name = 'monorail-t-pylon-columns';
  expansionJoints.name = 'monorail-expansion-joints';
  pylonCaps.layers.set(REFLECTION_EXCLUDE_LAYER);
  pylonCols.layers.set(REFLECTION_EXCLUDE_LAYER);
  expansionJoints.layers.set(REFLECTION_EXCLUDE_LAYER);

  for (let i = 0; i < pylonCount; i++) {
    const ps = 24.0 - i * 12.6;
    const c = evalViaductCurve(ps);
    _euler.set(0, c.yaw, 0);
    _quat.setFromEuler(_euler);

    // Flared T-head cap cradling both concrete straddle-beams below bridge bearings
    _pos.set(c.x, -1.78, c.z);
    _mat.compose(_pos, _quat, _scl);
    pylonCaps.setMatrixAt(i, _mat);

    // Deeply fluted octagonal concrete column descending 22m to the nocturnal boulevard
    _pos.set(c.x, -3.92, c.z);
    _mat.compose(_pos, _quat, _scl);
    pylonCols.setMatrixAt(i, _mat);

    // Beveled expansion-joint collar + stepped bridge bearing pedestal on both straddle-beams
    for (let side = 0; side < 2; side++) {
      const off = side === 0 ? -MONORAIL_SPEC.trackOffset : MONORAIL_SPEC.trackOffset;
      const bp = evalTrackPoint(ps, off, 0.0);
      _pos.set(bp.x, bp.y, bp.z);
      _mat.compose(_pos, _quat, _scl);
      expansionJoints.setMatrixAt(i * 2 + side, _mat);
    }
  }
  // Dedicated fluted concrete station support columns batched into pylonCols (zero extra draw call!)
  for (let i = 0; i < stPierCount; i++) {
    const ps = ST_S0 - 5.0 - i * ((ST_S0 - ST_S1 - 10.0) / (stPierCount - 1));
    const p = evalTrackPoint(ps, 6.9, -1.82);
    _euler.set(0, p.yaw, 0);
    _quat.setFromEuler(_euler);
    _pos.set(p.x, p.y, p.z);
    _mat.compose(_pos, _quat, _scl);
    pylonCols.setMatrixAt(pylonCount + i, _mat);
  }
  pylonCaps.instanceMatrix.needsUpdate = true;
  pylonCols.instanceMatrix.needsUpdate = true;
  expansionJoints.instanceMatrix.needsUpdate = true;
  pylonCaps.computeBoundingSphere();
  pylonCols.computeBoundingSphere();
  expansionJoints.computeBoundingSphere();
  scene.add(pylonCaps, pylonCols, expansionJoints);

  // Open-Web Beveled Warren-Truss Steel Signal Gantries (spaced cleanly so station departure board & lead cab stay 100% unobstructed!)
  const gantrySs = [-2.5, -72.0, -104.0, -136.0, -168.0, -200.0];
  const gPostL = createBeveledGantryColumnGeometry();
  gPostL.translate(-4.38, 0.0, 0.0);
  const gPostR = createBeveledGantryColumnGeometry();
  gPostR.translate(4.38, 0.0, 0.0);
  const gTruss = createBeveledSignalGantryTrussGeometry();
  gTruss.translate(0.0, 5.76, 0.0);
  const gSigL = createBeveledSignalHousingGeometry();
  gSigL.translate(-MONORAIL_SPEC.trackOffset, 5.05, 0.0);
  const gSigR = createBeveledSignalHousingGeometry();
  gSigR.translate(MONORAIL_SPEC.trackOffset, 5.05, 0.0);
  const gantryStructureGeo = track(mergeSimpleGeometries([gPostL, gPostR, gTruss, gSigL, gSigR]));
  [gPostL, gPostR, gTruss, gSigL, gSigR].forEach((g) => g.dispose());

  const gSigLampGeo = track(new THREE.CircleGeometry(0.125, 16));
  const gantryStructures = new THREE.InstancedMesh(gantryStructureGeo, darkSteelMat, gantrySs.length);
  const signalLampMat = track(new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    toneMapped: false,
  }));
  const gantrySigLamps = new THREE.InstancedMesh(gSigLampGeo, signalLampMat, gantrySs.length * 2);
  gantryStructures.name = 'monorail-signal-gantry-trusses';
  gantrySigLamps.name = 'monorail-signal-aspect-lamps';

  const _sigCol = new THREE.Color();
  for (let i = 0; i < gantrySs.length; i++) {
    const gs = gantrySs[i];
    const c = evalViaductCurve(gs);
    _euler.set(0, c.yaw, 0);
    _quat.setFromEuler(_euler);

    _pos.set(c.x, 0.0, c.z);
    _mat.compose(_pos, _quat, _scl);
    gantryStructures.setMatrixAt(i, _mat);

    for (let side = 0; side < 2; side++) {
      const off = side === 0 ? -MONORAIL_SPEC.trackOffset : MONORAIL_SPEC.trackOffset;
      const sp = evalTrackPoint(gs, off, 5.05);
      _pos.set(sp.x + c.tx * 0.16, sp.y + 0.10, sp.z + c.tz * 0.16);
      _mat.compose(_pos, _quat, _scl);
      gantrySigLamps.setMatrixAt(i * 2 + side, _mat);
      if (side === 0) {
        _sigCol.setRGB(0.24, 2.45, 1.18);
      } else {
        _sigCol.setRGB(2.45, 1.42, 0.22);
      }
      gantrySigLamps.setColorAt(i * 2 + side, _sigCol);
    }
  }
  gantryStructures.instanceMatrix.needsUpdate = true;
  gantrySigLamps.instanceMatrix.needsUpdate = true;
  if (gantrySigLamps.instanceColor) gantrySigLamps.instanceColor.needsUpdate = true;
  gantryStructures.computeBoundingSphere();
  gantrySigLamps.computeBoundingSphere();
  scene.add(gantryStructures, gantrySigLamps);

  // ---- 5. DIEGETIC VIADUCT FASCIA ARCHITECTURAL LED SPECTRUM LIGHT-RIBS (48 x 3 = 144 SEGMENTS) ----
  const VIA_LEDS = MONORAIL_SPEC.viaductLedSegments;
  const viaLedGeo = track(makeBeveledBar(0.095, 0.165, 3.05, 0.018));
  const viaLedMat = track(new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  }));
  const viaductLedInst = new THREE.InstancedMesh(viaLedGeo, viaLedMat, VIA_LEDS * 3);
  viaductLedInst.name = 'monorail-viaduct-diegetic-led-ribs';
  viaductLedInst.layers.set(REFLECTION_EXCLUDE_LAYER);

  const _ledCol = new THREE.Color();
  for (let i = 0; i < VIA_LEDS; i++) {
    const ls = 18.0 - i * 3.55;
    const c = evalViaductCurve(ls);
    _euler.set(0, c.yaw, 0);
    _quat.setFromEuler(_euler);

    // 1. Camera-facing right flank of inbound left concrete straddle-beam
    const pLInner = evalTrackPoint(ls, -MONORAIL_SPEC.trackOffset + hw + 0.046, -1.18);
    _pos.set(pLInner.x, pLInner.y, pLInner.z);
    _mat.compose(_pos, _quat, _scl);
    viaductLedInst.setMatrixAt(i * 3, _mat);

    // 2. Camera-facing outer right flank of outbound right concrete straddle-beam
    const pROuter = evalTrackPoint(ls, MONORAIL_SPEC.trackOffset + hw + 0.046, -1.18);
    _pos.set(pROuter.x, pROuter.y, pROuter.z);
    _mat.compose(_pos, _quat, _scl);
    viaductLedInst.setMatrixAt(i * 3 + 1, _mat);

    // 3. Outer left flank of inbound left concrete straddle-beam (visible under negative yaw drag)
    const pLOuter = evalTrackPoint(ls, -(MONORAIL_SPEC.trackOffset + hw + 0.046), -1.18);
    _pos.set(pLOuter.x, pLOuter.y, pLOuter.z);
    _mat.compose(_pos, _quat, _scl);
    viaductLedInst.setMatrixAt(i * 3 + 2, _mat);

    _ledCol.setRGB(1.15, 0.50, 0.16);
    viaductLedInst.setColorAt(i * 3, _ledCol);
    viaductLedInst.setColorAt(i * 3 + 1, _ledCol);
    viaductLedInst.setColorAt(i * 3 + 2, _ledCol);
  }
  viaductLedInst.instanceMatrix.needsUpdate = true;
  if (viaductLedInst.instanceColor) viaductLedInst.instanceColor.needsUpdate = true;
  viaductLedInst.computeBoundingSphere();
  scene.add(viaductLedInst);

  // ---- 6. ILLUMINATED MODERN TRANSIT STATION PLATFORM & CANTILEVERED CANOPY (MIDGROUND ANCHOR) ----
  // Real-time half-resolution planar reflection on the wet granite station platform concourse!
  const platformReflection = track(createPlanarReflection({
    yLevel: ST_Y,
    hdrFloatSupported,
    clipBias: 0.012,
  }));

  const platDeckProf = [
    [4.10, ST_Y],
    [9.65, ST_Y],
  ];
  const platSurfaceGeo = track(buildSweptTrackGeometry(platDeckProf, 0, ST_S0, ST_S1, 32, 0.18, 0.25));
  const wetPlatformUniforms = {
    tReflection: { value: platformReflection.texture },
    uTextureMatrix: { value: platformReflection.textureMatrix },
    tConcreteMap: { value: wetConcrete.map },
    tRoughMap: { value: wetConcrete.roughnessMap },
    uFogColor: { value: new THREE.Color(fogHex) },
    uFogDensity: { value: fogDensity },
    uMistGlow: { value: 0.25 },
  };
  const wetPlatformMat = track(new THREE.ShaderMaterial({
    uniforms: wetPlatformUniforms,
    vertexShader: `
      uniform mat4 uTextureMatrix;
      varying vec4 vReflectCoord;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflectCoord = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: WET_PLATFORM_FRAGMENT_SHADER,
  }));
  const platformSurfaceMesh = new THREE.Mesh(platSurfaceGeo, wetPlatformMat);
  platformSurfaceMesh.name = 'monorail-station-wet-platform';
  scene.add(platformSurfaceMesh);

  // Glowing Yellow-Amber Tactile Safety Strip (+0.025m above platform surface -> zero Z-fighting!)
  const tactileProf = [
    [4.26, ST_Y + 0.025],
    [4.70, ST_Y + 0.025],
  ];
  const tactileGeo = track(buildSweptTrackGeometry(tactileProf, 0, ST_S0, ST_S1, 32, 0.4, 1.0));
  const tactileMat = track(new THREE.MeshStandardMaterial({
    color: 0xffc834,
    emissive: 0xffa818,
    emissiveIntensity: 0.96,
    roughness: 0.45,
    metalness: 0.08,
  }));
  const tactileMesh = new THREE.Mesh(tactileGeo, tactileMat);
  tactileMesh.name = 'monorail-station-tactile-strip';
  scene.add(tactileMesh);

  // Beveled Platform Safety Half-Gates & Translucent Laminated Glass Screen Panels
  const gateCount = 13;
  const gateFrameGeo = track(createBeveledPlatformGateFrameGeometry());
  const gateGlassGeo = track(makeBeveledBar(0.05, 0.92, 2.68, 0.01));
  const gateGlassMat = track(new THREE.MeshStandardMaterial({
    color: 0x8cccf4,
    emissive: 0x184870,
    emissiveIntensity: 0.35,
    roughness: 0.12,
    metalness: 0.25,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  }));
  const gateFrames = new THREE.InstancedMesh(gateFrameGeo, darkSteelMat, gateCount);
  const gateGlass = new THREE.InstancedMesh(gateGlassGeo, gateGlassMat, gateCount);
  gateFrames.name = 'monorail-platform-gate-frames';
  gateGlass.name = 'monorail-platform-gate-glass';
  for (let i = 0; i < gateCount; i++) {
    const gs = ST_S0 - 1.8 - i * ((ST_S0 - ST_S1 - 3.6) / (gateCount - 1));
    const p = evalTrackPoint(gs, 4.18, ST_Y + 0.64);
    _euler.set(0, p.yaw, 0);
    _quat.setFromEuler(_euler);
    _pos.set(p.x, p.y, p.z);
    _mat.compose(_pos, _quat, _scl);
    gateFrames.setMatrixAt(i, _mat);
    _pos.set(p.x, p.y + 0.04, p.z);
    _mat.compose(_pos, _quat, _scl);
    gateGlass.setMatrixAt(i, _mat);
  }
  gateFrames.instanceMatrix.needsUpdate = true;
  gateGlass.instanceMatrix.needsUpdate = true;
  gateFrames.computeBoundingSphere();
  gateGlass.computeBoundingSphere();
  scene.add(gateFrames, gateGlass);

  // Cantilevered Gull-Wing Dark-Steel Station Canopy Ribs (exact centerline coordinate space!)
  const canopyRibCount = 10;
  const canopyRibGeo = track(createStationCanopyRibGeometry());
  const canopyRibs = new THREE.InstancedMesh(canopyRibGeo, darkSteelMat, canopyRibCount);
  canopyRibs.name = 'monorail-station-canopy-ribs';
  for (let i = 0; i < canopyRibCount; i++) {
    const rs = ST_S0 - 1.0 - i * ((ST_S0 - ST_S1 - 2.0) / (canopyRibCount - 1));
    const c = evalViaductCurve(rs);
    _euler.set(0, c.yaw, 0);
    _quat.setFromEuler(_euler);
    _pos.set(c.x, 0.0, c.z);
    _mat.compose(_pos, _quat, _scl);
    canopyRibs.setMatrixAt(i, _mat);
  }
  canopyRibs.instanceMatrix.needsUpdate = true;
  canopyRibs.computeBoundingSphere();
  scene.add(canopyRibs);

  // Cantilevered Architectural Canopy Tinted Glazing Roof (overhanging outbound track from x=+1.46 to +9.45!)
  const canopyRoofProf = [
    [1.46, 6.08],
    [4.62, 5.82],
    [9.45, 5.32],
    [9.45, 5.48],
    [4.62, 5.98],
    [1.46, 6.22],
    [1.46, 6.08],
  ];
  const canopyRoofGeo = track(buildSweptTrackGeometry(canopyRoofProf, 0, ST_S0 + 0.6, ST_S1 - 0.6, 32, 0.25, 0.5));
  const canopyGlassMat = track(new THREE.MeshStandardMaterial({
    color: 0x365474,
    roughness: 0.14,
    metalness: 0.58,
    transparent: true,
    opacity: 0.74,
    envMapIntensity: 1.45,
  }));
  const canopyRoofMesh = new THREE.Mesh(canopyRoofGeo, canopyGlassMat);
  canopyRoofMesh.name = 'monorail-station-canopy-glass';
  scene.add(canopyRoofMesh);

  // Warm 3100K Recessed Overhead Platform Cove Light Strip
  const coveProf = [
    [4.85, 5.66],
    [6.65, 5.46],
  ];
  const coveGeo = track(buildSweptTrackGeometry(coveProf, 0, ST_S0 - 0.6, ST_S1 + 0.6, 24, 0.2, 1.0));
  const coveMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.52, 1.10, 0.64),
    side: THREE.DoubleSide,
    toneMapped: false,
  }));
  const coveMesh = new THREE.Mesh(coveGeo, coveMat);
  coveMesh.name = 'monorail-station-warm-cove-light';
  scene.add(coveMesh);

  // 32-Segment Dual-Row Diegetic Electric-Cyan/White Mid/Treble Architectural LED Bars along Canopy Wing & Platform Soffit!
  const CANOPY_LEDS = MONORAIL_SPEC.canopyLedSegments;
  const canopyLedGeo = track(makeBeveledBar(0.18, 0.20, 1.20, 0.025));
  const canopyLedMat = track(new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  }));
  const canopyLedInst = new THREE.InstancedMesh(canopyLedGeo, canopyLedMat, CANOPY_LEDS * 2);
  canopyLedInst.name = 'monorail-station-canopy-diegetic-leds';
  for (let i = 0; i < CANOPY_LEDS; i++) {
    const cs = ST_S0 - 0.6 - i * ((ST_S0 - ST_S1 - 1.2) / (CANOPY_LEDS - 1));
    const pOuter = evalTrackPoint(cs, 1.44, 6.02);
    _euler.set(0, pOuter.yaw, 0);
    _quat.setFromEuler(_euler);
    _pos.set(pOuter.x, pOuter.y, pOuter.z);
    _mat.compose(_pos, _quat, _scl);
    canopyLedInst.setMatrixAt(i * 2, _mat);

    const pSoffit = evalTrackPoint(cs, 4.38, 5.72);
    _pos.set(pSoffit.x, pSoffit.y, pSoffit.z);
    _mat.compose(_pos, _quat, _scl);
    canopyLedInst.setMatrixAt(i * 2 + 1, _mat);

    _ledCol.setRGB(0.28, 0.94, 1.38);
    canopyLedInst.setColorAt(i * 2, _ledCol);
    canopyLedInst.setColorAt(i * 2 + 1, _ledCol);
  }
  canopyLedInst.instanceMatrix.needsUpdate = true;
  if (canopyLedInst.instanceColor) canopyLedInst.instanceColor.needsUpdate = true;
  canopyLedInst.computeBoundingSphere();
  scene.add(canopyLedInst);

  // Crisp Hanging Station Departure-Board / Route-Status Display with Embedded Live Spectrum Meter
  const canopyBands = new Float32Array(CANOPY_LEDS);
  canopyBands.fill(0.14);
  const viaductBands = new Float32Array(VIA_LEDS);
  viaductBands.fill(0.12);

  const boardGroup = new THREE.Group();
  const boardPt = evalTrackPoint(-23.5, 5.65, 4.32);
  boardGroup.position.set(boardPt.x, boardPt.y, boardPt.z);
  boardGroup.rotation.y = boardPt.yaw - 0.12;
  boardGroup.name = 'monorail-station-departure-board';

  const bHouse = makeBeveledBar(4.65, 1.28, 0.26, 0.035);
  const bHangL = makeBeveledBar(0.09, 1.25, 0.09, 0.015);
  bHangL.translate(-1.65, 0.98, 0);
  const bHangR = makeBeveledBar(0.09, 1.25, 0.09, 0.015);
  bHangR.translate(1.65, 0.98, 0);
  const boardFrameGeo = track(mergeSimpleGeometries([bHouse, bHangL, bHangR]));
  [bHouse, bHangL, bHangR].forEach((g) => g.dispose());
  const boardHousing = new THREE.Mesh(boardFrameGeo, darkSteelMat);

  const boardScreenUniforms = {
    uBoardTex: { value: boardTex },
    uBands: { value: canopyBands },
    uActivity: { value: 0.25 },
    uShowSpectrum: { value: 1.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
  };
  const boardScreenMat = track(new THREE.ShaderMaterial({
    uniforms: boardScreenUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: STATION_BOARD_SPECTRUM_FRAGMENT_SHADER,
    toneMapped: false,
  }));
  const boardScreenGeo = track(new THREE.PlaneGeometry(4.38, 1.08));
  const boardScreen = new THREE.Mesh(boardScreenGeo, boardScreenMat);
  boardScreen.position.z = 0.14;
  boardGroup.add(boardHousing, boardScreen);
  scene.add(boardGroup);

  // ---- 7. SLEEK ARTICULATED 5-CAR INBOUND + 4-CAR OUTBOUND MONORAIL TRAINS (BATCHED INSTANCEDMESH) ----
  const TOTAL_CARS = MONORAIL_SPEC.inboundCarCount + MONORAIL_SPEC.outboundCarCount; // 9 sculpted cars!
  const TOTAL_BELLOWS = (MONORAIL_SPEC.inboundCarCount - 1) + (MONORAIL_SPEC.outboundCarCount - 1); // 7 pleated joints!

  const trainBodyMat = track(new THREE.MeshStandardMaterial({
    color: 0xd6dfec,
    roughness: 0.24,
    metalness: 0.80,
    ...(library?.brushedMetal?.roughnessMap ? { roughnessMap: library.brushedMetal.roughnessMap } : {}),
    envMapIntensity: 1.42,
  }));

  const trainObsidianMat = track(new THREE.MeshStandardMaterial({
    color: 0x141b26,
    roughness: 0.30,
    metalness: 0.74,
    envMapIntensity: 1.14,
  }));

  const trainLiveryMat = track(new THREE.MeshStandardMaterial({
    color: 0x1896e8,
    emissive: 0x0c62b2,
    emissiveIntensity: 1.05,
    roughness: 0.22,
    metalness: 0.58,
  }));

  const cabinWinUniforms = {
    uCabinGlow: { value: 1.54 },
    uTime: { value: 0.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
  };
  const cabinWinMat = track(new THREE.ShaderMaterial({
    uniforms: cabinWinUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER,
    toneMapped: false,
  }));

  const carBodyGeo = track(createMonorailCarBodyGeometry(MONORAIL_SPEC.carLength));

  // Merge U-channel bogie straddle skirt + twin beveled rooftop HVAC pods into 1 rigid dark-obsidian car chassis!
  const rawSkirt = createStraddleBogieSkirtGeometry(MONORAIL_SPEC.carLength - 0.08);
  const rawHvacF = createBeveledHvacPodGeometry();
  rawHvacF.translate(0, 2.82, 2.1);
  const rawHvacR = createBeveledHvacPodGeometry();
  rawHvacR.translate(0, 2.82, -2.1);
  const carChassisGeo = track(mergeSimpleGeometries([rawSkirt, rawHvacF, rawHvacR]));
  [rawSkirt, rawHvacF, rawHvacR].forEach((g) => g.dispose());

  // Tilt passenger window strips by exact 0.02985 rad tumblehome angle at x = ±1.370m (+15mm proud of beveled silver body!)
  const winL = new THREE.PlaneGeometry(MONORAIL_SPEC.carLength * 0.88, 0.94);
  winL.rotateY(-Math.PI * 0.5);
  winL.rotateZ(-0.02985);
  winL.translate(-1.370, 1.56, 0);
  const winR = new THREE.PlaneGeometry(MONORAIL_SPEC.carLength * 0.88, 0.94);
  winR.rotateY(Math.PI * 0.5);
  winR.rotateZ(0.02985);
  winR.translate(1.370, 1.56, 0);
  const carWindowGeo = track(mergeSimpleGeometries([winL, winR]));
  winL.dispose();
  winR.dispose();

  // Raised electric-cyan architectural beltline livery stripes proud of the ±1.375m waist bevel!
  const liveryL = makeBeveledBar(0.048, 0.22, MONORAIL_SPEC.carLength * 0.97, 0.011);
  liveryL.translate(-1.384, 0.86, 0);
  const liveryR = makeBeveledBar(0.048, 0.22, MONORAIL_SPEC.carLength * 0.97, 0.011);
  liveryR.translate(1.384, 0.86, 0);
  const carLiveryGeo = track(mergeSimpleGeometries([liveryL, liveryR]));
  liveryL.dispose();
  liveryR.dispose();

  const bellowsGeo = track(createPleatedBellowsGeometry());

  const trainBodyInst = new THREE.InstancedMesh(carBodyGeo, trainBodyMat, TOTAL_CARS);
  const trainSkirtInst = new THREE.InstancedMesh(carChassisGeo, trainObsidianMat, TOTAL_CARS);
  const trainWindowInst = new THREE.InstancedMesh(carWindowGeo, cabinWinMat, TOTAL_CARS);
  const trainLiveryInst = new THREE.InstancedMesh(carLiveryGeo, trainLiveryMat, TOTAL_CARS);
  const trainBellowsInst = new THREE.InstancedMesh(bellowsGeo, neopreneMat, TOTAL_BELLOWS);

  [trainBodyInst, trainSkirtInst, trainWindowInst, trainLiveryInst, trainBellowsInst].forEach((im) => {
    im.frustumCulled = false;
  });
  trainBodyInst.name = 'monorail-train-bodies';
  trainSkirtInst.name = 'monorail-train-straddle-skirts';
  trainWindowInst.name = 'monorail-train-parallax-windows';
  trainLiveryInst.name = 'monorail-train-livery-stripes';
  trainBellowsInst.name = 'monorail-train-articulated-bellows';
  scene.add(trainBodyInst, trainSkirtInst, trainWindowInst, trainLiveryInst, trainBellowsInst);

  // Subtle cool electrical power-rail contact glints along side busbars on strong musical transients
  const sparkGeo = track(new THREE.SphereGeometry(0.11, 10, 8));
  const sparkMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.60, 1.55, 2.35),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }));
  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MONORAIL_SPEC.inboundCarCount * 2);
  sparkInst.frustumCulled = false;
  sparkInst.name = 'monorail-power-rail-sparks';
  sparkInst.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(sparkInst);

  // ---- 7b. BATCHED AERODYNAMIC CAB NOSES, STRADDLE COWLINGS, WINDSHIELDS, HEADLIGHTS & RUBY TAIL LAMPS ----
  // All 3 cab ends (0 = inbound lead cab, 1 = outbound rear ruby tail cab, 2 = inbound rear ruby tail cab)
  // share instanced sculpted geometry in car-end coordinates, slashing 18 separate cab meshes down to 6!
  const CAB_COUNT = 3;
  const cabZ0 = MONORAIL_SPEC.carLength * 0.5 - 0.06; // +4.44m

  const cabNosePart = createAerodynamicCabNoseGeometry();
  cabNosePart.translate(0, 0, cabZ0);
  const cabNoseGeo = track(cabNosePart);

  const cabSkirtPart = createCabStraddleSkirtExtensionGeometry();
  cabSkirtPart.translate(0, 0, MONORAIL_SPEC.carLength * 0.5 - 0.08);
  const cabVisorPart = createRakedWindshieldGeometry(1.88, 1.44);
  cabVisorPart.translate(0, 1.68, cabZ0 + 2.68);
  const cabObsidianGeo = track(mergeSimpleGeometries([cabSkirtPart, cabVisorPart]));
  cabSkirtPart.dispose();
  cabVisorPart.dispose();

  const wsPart = createRakedWindshieldGeometry(1.72, 1.28);
  wsPart.translate(0, 1.68, cabZ0 + 2.72);
  const windshieldGeo = track(wsPart);
  const windshieldMat = track(new THREE.MeshStandardMaterial({
    color: 0x0c182a,
    roughness: 0.06,
    metalness: 0.82,
    envMapIntensity: 1.95,
  }));

  const nacPart = makeBeveledBar(1.52, 0.30, 0.28, 0.028);
  nacPart.translate(0, 0.72, cabZ0 + 3.33);
  const nacelleGeo = track(nacPart);

  const cabNoseInst = new THREE.InstancedMesh(cabNoseGeo, trainBodyMat, CAB_COUNT);
  const cabObsidianInst = new THREE.InstancedMesh(cabObsidianGeo, trainObsidianMat, CAB_COUNT);
  const cabWindshieldInst = new THREE.InstancedMesh(windshieldGeo, windshieldMat, CAB_COUNT);
  const cabNacelleInst = new THREE.InstancedMesh(nacelleGeo, neopreneMat, CAB_COUNT);
  [cabNoseInst, cabObsidianInst, cabWindshieldInst, cabNacelleInst].forEach((im) => {
    im.frustumCulled = false;
  });
  cabNoseInst.name = 'monorail-cab-noses';
  cabObsidianInst.name = 'monorail-cab-cowlings-and-visors';
  cabWindshieldInst.name = 'monorail-cab-windshields';
  cabNacelleInst.name = 'monorail-cab-lamp-nacelles';
  scene.add(cabNoseInst, cabObsidianInst, cabWindshieldInst, cabNacelleInst);

  // Hero Inbound Lead Cab forward-only details (cheek livery stripes, LED rollsign, HDR headlights & volumetric cones)
  const leadCabGroup = new THREE.Group();
  leadCabGroup.name = 'monorail-hero-lead-cab';
  scene.add(leadCabGroup);

  const nsL = makeBeveledBar(0.050, 0.20, 2.35, 0.012);
  nsL.rotateY(0.145);
  nsL.translate(-1.20, 0.86, cabZ0 + 1.15);
  const nsR = makeBeveledBar(0.050, 0.20, 2.35, 0.012);
  nsR.rotateY(-0.145);
  nsR.translate(1.20, 0.86, cabZ0 + 1.15);
  const noseStripesGeo = track(mergeSimpleGeometries([nsL, nsR]));
  nsL.dispose();
  nsR.dispose();
  const noseStripesMesh = new THREE.Mesh(noseStripesGeo, trainLiveryMat);
  leadCabGroup.add(noseStripesMesh);

  // Glowing interior LED destination rollsign proud inside upper windshield brow
  const rollsignGeo = track(new THREE.PlaneGeometry(0.96, 0.21));
  const rollsignMat = track(new THREE.MeshBasicMaterial({
    map: rollsignTex,
    toneMapped: false,
  }));
  const rollsignMesh = new THREE.Mesh(rollsignGeo, rollsignMat);
  rollsignMesh.position.set(0, 2.02, cabZ0 + 2.40);
  rollsignMesh.rotation.x = -0.793;
  leadCabGroup.add(rollsignMesh);

  // Twin HDR warm-white LED projector headlights + DRL accent bars proud on front nacelle
  const headlampMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.65, 2.44, 2.04),
    toneMapped: false,
  }));
  const hlPartL = makeBeveledBar(0.38, 0.16, 0.10, 0.018);
  hlPartL.translate(-0.48, 0.72, cabZ0 + 3.45);
  const hlPartR = makeBeveledBar(0.38, 0.16, 0.10, 0.018);
  hlPartR.translate(0.48, 0.72, cabZ0 + 3.45);
  const hlDrl = makeBeveledBar(0.46, 0.055, 0.09, 0.012);
  hlDrl.translate(0.0, 0.72, cabZ0 + 3.44);
  const headlampsGeo = track(mergeSimpleGeometries([hlPartL, hlPartR, hlDrl]));
  [hlPartL, hlPartR, hlDrl].forEach((g) => g.dispose());
  const headlampsMesh = new THREE.Mesh(headlampsGeo, headlampMat);
  leadCabGroup.add(headlampsMesh);

  // Twin Focused Depth-Softened Volumetric Headlamp Light Cones sweeping ahead along the concrete straddle-beam
  const coneLPart = new THREE.ConeGeometry(1.08, 15.5, 20, 1, true);
  coneLPart.rotateX(-Math.PI * 0.5);
  coneLPart.translate(-0.48, 0.58, cabZ0 + 11.20);
  const coneRPart = new THREE.ConeGeometry(1.08, 15.5, 20, 1, true);
  coneRPart.rotateX(-Math.PI * 0.5);
  coneRPart.translate(0.48, 0.58, cabZ0 + 11.20);
  const mergedConesGeo = track(mergeSimpleGeometries([coneLPart, coneRPart]));
  coneLPart.dispose();
  coneRPart.dispose();

  const coneUniforms = {
    uIntensity: { value: 0.22 },
    uColor: { value: new THREE.Color(1.0, 0.94, 0.80) },
  };
  const coneMat = track(new THREE.ShaderMaterial({
    uniforms: coneUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNorm = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: HEADLAMP_CONE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  }));
  const leadConesMesh = new THREE.Mesh(mergedConesGeo, coneMat);
  leadConesMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  leadConesMesh.userData.aovHideInGeoPass = true;
  leadCabGroup.add(leadConesMesh);

  const leadHeadLight = new THREE.PointLight(0xfff0d4, 9.5, 34, 1.5);
  leadHeadLight.position.set(0, 1.35, cabZ0 + 5.8);
  leadCabGroup.add(leadHeadLight);

  // Batched Glowing Ruby-Crimson Tail Lamp Clusters on Outbound Express & Inbound Rear Tail Cab (1 draw call!)
  const tailLampMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.95, 0.16, 0.22),
    toneMapped: false,
  }));
  const tBar = makeBeveledBar(1.38, 0.11, 0.10, 0.016);
  tBar.translate(0, 0.72, cabZ0 + 3.44);
  const tPodL = makeBeveledBar(0.36, 0.17, 0.10, 0.018);
  tPodL.translate(-0.48, 0.72, cabZ0 + 3.46);
  const tPodR = makeBeveledBar(0.36, 0.17, 0.10, 0.018);
  tPodR.translate(0.48, 0.72, cabZ0 + 3.46);
  const tailClusterGeo = track(mergeSimpleGeometries([tBar, tPodL, tPodR]));
  [tBar, tPodL, tPodR].forEach((g) => g.dispose());
  const tailLampsInst = new THREE.InstancedMesh(tailClusterGeo, tailLampMat, 2);
  tailLampsInst.frustumCulled = false;
  tailLampsInst.name = 'monorail-ruby-tail-lamps';
  scene.add(tailLampsInst);

  // ---- 8. LAYERED MID- & FAR-DISTANCE CHAMFERED METROPOLIS TOWERS, 3D MIST & BOULEVARD ----
  const bldgRng = mulberry32(49103);
  const bldgCount = 74;
  const bldgGeo = track(createChamferedSkyscraperGeometry());
  const crownGeo = track(createBeveledTowerCrownGeometry());

  const bldgMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: skyscraperMaps.map,
    emissiveMap: skyscraperMaps.emissiveMap,
    emissive: 0xffdfb8,
    emissiveIntensity: 0.56,
    roughness: 0.44,
    metalness: 0.52,
    envMapIntensity: 0.62,
  }));
  const crownMat = track(new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.52,
    metalness: 0.64,
  }));
  const beaconGeo = track(new THREE.SphereGeometry(0.28, 8, 8));
  const beaconMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 0.18, 0.18),
    toneMapped: false,
  }));

  const buildings = new THREE.InstancedMesh(bldgGeo, bldgMat, bldgCount);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, bldgCount);
  const beaconPositions = [];
  buildings.name = 'monorail-nocturnal-skyline-towers';
  crowns.name = 'monorail-skyline-penthouses';
  const _bCol = new THREE.Color();

  for (let i = 0; i < bldgCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const isFar = i >= 46;
    const sDist = isFar
      ? (-112.0 - bldgRng() * 122.0)
      : (10.0 - (i * 4.3) - bldgRng() * 6.0);
    const c = evalViaductCurve(sDist);

    const minOff = (side > 0 && sDist < -12 && sDist > -74) ? 20.5 : 16.5;
    const latOff = isFar
      ? (side * (12.0 + bldgRng() * 66.0))
      : (side * (minOff + (i % 3) * 11.2 + bldgRng() * 13.5));

    const bw = 6.8 + bldgRng() * 11.5;
    const bd = 7.2 + bldgRng() * 12.0;
    const bhTower = isFar ? (34.0 + bldgRng() * 74.0) : (24.0 + bldgRng() * 58.0);
    const baseY = -19.0;

    const wx = c.x + c.nx * latOff;
    const wz = c.z + c.nz * latOff;

    _euler.set(0, c.yaw + (bldgRng() - 0.5) * 0.08, 0);
    _quat.setFromEuler(_euler);
    _pos.set(wx, baseY + bhTower * 0.5, wz);
    _scl.set(bw, bhTower, bd);
    _mat.compose(_pos, _quat, _scl);
    buildings.setMatrixAt(i, _mat);

    // Subtle per-tower cool-indigo vs steel-slate curtain-wall variation for natural urban depth recession
    const shade = isFar ? (0.58 + (i % 5) * 0.05) : (0.76 + (i % 4) * 0.07);
    _bCol.setRGB(shade * 0.92, shade * 0.96, shade * 1.06);
    buildings.setColorAt(i, _bCol);

    const cw = bw * (0.58 + bldgRng() * 0.22);
    const cd = bd * (0.58 + bldgRng() * 0.22);
    const chCrown = 3.2 + bldgRng() * 5.8;
    _pos.set(wx, baseY + bhTower + chCrown * 0.45, wz);
    _scl.set(cw, chCrown, cd);
    _mat.compose(_pos, _quat, _scl);
    crowns.setMatrixAt(i, _mat);

    if (bhTower > 42.0 && beaconPositions.length < 32) {
      beaconPositions.push({
        x: wx,
        y: baseY + bhTower + chCrown + 0.65,
        z: wz,
      });
    }
  }
  buildings.instanceMatrix.needsUpdate = true;
  if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  buildings.computeBoundingSphere();
  crowns.computeBoundingSphere();
  scene.add(buildings, crowns);

  const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, Math.max(1, beaconPositions.length));
  beacons.name = 'monorail-aviation-beacons';
  _scl.set(1, 1, 1);
  _quat.identity();
  for (let i = 0; i < beaconPositions.length; i++) {
    const bp = beaconPositions[i];
    _pos.set(bp.x, bp.y, bp.z);
    _mat.compose(_pos, _quat, _scl);
    beacons.setMatrixAt(i, _mat);
  }
  beacons.instanceMatrix.needsUpdate = true;
  beacons.computeBoundingSphere();
  scene.add(beacons);

  // Dark wet boulevard canyon floor far below the viaduct T-pylons (y = -18.5m)
  const avenueGeo = track(new THREE.PlaneGeometry(260, 340));
  avenueGeo.rotateX(-Math.PI * 0.5);
  const avenueMat = track(new THREE.MeshStandardMaterial({
    color: 0x090e18,
    roughness: 0.40,
    metalness: 0.28,
    envMapIntensity: 0.45,
  }));
  const avenueMesh = new THREE.Mesh(avenueGeo, avenueMat);
  avenueMesh.position.set(0, -18.5, -100);
  avenueMesh.name = 'monorail-lower-boulevard';
  avenueMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(avenueMesh);

  // Slow distant beveled boulevard traffic light streaks gliding far beneath the elevated viaduct (1 InstancedMesh!)
  const TRAFFIC_COUNT = 28;
  const trafficGeo = track(makeBeveledBar(0.16, 0.10, 3.2, 0.02));
  const trafficMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const trafficInst = new THREE.InstancedMesh(trafficGeo, trafficMat, TRAFFIC_COUNT);
  trafficInst.frustumCulled = false;
  trafficInst.name = 'monorail-boulevard-traffic-streaks';
  trafficInst.layers.set(REFLECTION_EXCLUDE_LAYER);

  const trafficSeeds = [];
  const tRng = mulberry32(61421);
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    trafficSeeds.push({
      s0: -180.0 + tRng() * 200.0,
      lane: dir * (4.2 + tRng() * 5.4),
      speed: 6.5 + tRng() * 5.0,
      dir,
    });
    trafficInst.setColorAt(
      i,
      dir > 0 ? _bCol.setRGB(1.42, 1.12, 0.66) : _bCol.setRGB(1.75, 0.10, 0.14)
    );
  }
  if (trafficInst.instanceColor) trafficInst.instanceColor.needsUpdate = true;
  scene.add(trafficInst);

  // Seam-Free 3D Raymarched Nocturnal Metropolitan Canyon Mist beneath the viaduct (volumetric-strata.js!)
  let mistStrata = null;
  if (library?.noise3D && library?.blueNoise) {
    mistStrata = track(createVolumetricStrataLayer({
      type: 'street-fog',
      noise3D: library.noise3D,
      blueNoise: library.blueNoise,
      center: [0, -9.2, -92],
      size: [148, 17, 210],
      density: 0.72,
      steps: isSoftwareGl ? 6 : 18,
      primaryColor: 0x264b82,
      secondaryColor: 0x1e6094,
      accentColor: 0xffa858,
      opacity: 0.58,
      additive: false,
    }));
    mistStrata.mesh.name = 'monorail-volumetric-canyon-mist';
    mistStrata.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
    mistStrata.mesh.userData.aovHideInGeoPass = true;
    scene.add(mistStrata.mesh);
  }

  // ---- 9. BALANCED WARM-VS-COOL NOCTURNAL LIGHTING RIG ----
  const moonKey = new THREE.DirectionalLight(0x8ebaf2, 1.58);
  moonKey.position.set(-16, 28, 22);
  scene.add(moonKey);

  const nightHemi = new THREE.HemisphereLight(0x4c76b8, 0x281d18, 0.82);
  scene.add(nightHemi);

  const stPt1 = evalTrackPoint(-28, 5.8, 4.6);
  const stationLight1 = new THREE.PointLight(0xffb868, 12.5, 30, 1.55);
  stationLight1.position.set(stPt1.x, stPt1.y, stPt1.z);
  scene.add(stationLight1);

  const stPt2 = evalTrackPoint(-54, 5.8, 4.6);
  const stationLight2 = new THREE.PointLight(0xffb868, 11.0, 30, 1.55);
  stationLight2.position.set(stPt2.x, stPt2.y, stPt2.z);
  scene.add(stationLight2);

  // Pre-allocated scratch helpers (ZERO per-frame heap allocations!)
  const _lookTarget = new THREE.Vector3();
  const _tintCol = new THREE.Color(0xffffff);
  const _cBase = new THREE.Color();
  const _cHot = new THREE.Color();
  const _cOut = new THREE.Color();
  const _sclUnit = new THREE.Vector3(1, 1, 1);

  const metrics = {
    leadCarS: MONORAIL_SPEC.inboundStartS,
    leadCarX: 0,
    leadCarZ: MONORAIL_SPEC.inboundStartS,
    outboundCarS: MONORAIL_SPEC.outboundStartS,
    viaductLedMean: 0.12,
    canopyLedMean: 0.14,
    bassPulse: 0,
    midCascade: 0,
    mistGlow: 0,
    hasFeedbackBuffer: false,
    usesMotionTrailSmear: false,
  };

  return {
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    vFovDeg: MONORAIL_SPEC.vFovDeg,
    initialTime: MONORAIL_SPEC.initialTime,
    exposure: 1.06,
    chromatic: 0.0004,
    vignette: 0.22,
    grain: 0.008,
    anamorphic: 0.12,
    anamorphicTint: 0x76c8ff,
    gradeSat: 1.06,
    bloom: { threshold: 1.26, strength: 0.35, radius: 0.33 },
    cameraConfig: {
      baseDist: 16.0,
      heroHalfWidth: 7.4,
      margin: 1.08,
      minFactor: 0.94,
      maxFactor: 1.24,
    },

    update({
      ballistics: b,
      camera,
      yaw,
      pitch,
      aspect,
      dt,
      stageRig,
      audioData,
      colorTintHex,
      colorTintStrength,
      showEqLine,
      eqLineStyle,
    }) {
      const rig = Number(stageRig) || 0;
      const drive = computeMonorailAudioDrive(b, rig);
      const pose = computeMonorailCameraPose(yaw, pitch, b.slowTime, aspect);

      // Enable REFLECTION_EXCLUDE_LAYER on mainCamera so below-platform viaduct meshes, volumetric mist &
      // headlamp cones render in main pass while platformReflection automatically skips them (< 85 draw calls!)
      camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
      camera.position.set(pose.camX, pose.camY, pose.camZ);
      _lookTarget.set(pose.targetX, pose.targetY, pose.targetZ);
      camera.lookAt(_lookTarget);
      camera.updateMatrixWorld(true);

      // Top-Bar Color Tray tinting (shifts architectural LEDs & signage cleanly while concrete & zenith stay true!)
      const tintStr = colorTintHex && colorTintStrength > 0.001 ? clampVal(colorTintStrength, 0, 0.85) : 0.0;
      if (tintStr > 0.001) {
        _tintCol.set(colorTintHex);
      } else {
        _tintCol.setHex(0xffffff);
      }

      // 1. Update Sky & 3D Volumetric Canyon Mist Strata
      skyUniforms.uMistGlow.value = 0.20 + drive.mistGlow * 0.85;
      skyUniforms.uTintColor.value.copy(_tintCol);
      skyUniforms.uTintStrength.value = tintStr;

      if (mistStrata) {
        mistStrata.uniforms.uTime.value = b.simTime;
        mistStrata.uniforms.uAudioEnergy.value = drive.mistGlow;
        mistStrata.uniforms.uHighShimmer.value = drive.highSparkle;
        mistStrata.uniforms.uOpacity.value = 0.46 + drive.mistGlow * 0.22;
        if (tintStr > 0.001) {
          mistStrata.uniforms.uSecondaryColor.value.setHex(0x1e6094).lerp(_tintCol, tintStr * 0.45);
        } else {
          mistStrata.uniforms.uSecondaryColor.value.setHex(0x1e6094);
        }
      }
      wetPlatformUniforms.uMistGlow.value = 0.22 + drive.mistGlow * 0.65;

      // 2. Update 5-Car Articulated Inbound Monorail Train + 4-Car Outbound Express Car-by-Car Along Curve!
      let carSlot = 0;
      let bellowSlot = 0;
      let prevKin = null;

      for (let c = 0; c < MONORAIL_SPEC.inboundCarCount; c++) {
        const kin = computeMonorailTrainKinematics(b.simTime, c, 1);
        _euler.set(0, kin.yaw, 0);
        _quat.setFromEuler(_euler);
        _pos.set(kin.x, kin.y, kin.z);
        _mat.compose(_pos, _quat, _sclUnit);

        trainBodyInst.setMatrixAt(carSlot, _mat);
        trainSkirtInst.setMatrixAt(carSlot, _mat);
        trainWindowInst.setMatrixAt(carSlot, _mat);
        trainLiveryInst.setMatrixAt(carSlot, _mat);

        if (c === 0) {
          leadCabGroup.position.set(kin.x, kin.y, kin.z);
          leadCabGroup.rotation.y = kin.yaw;
          cabNoseInst.setMatrixAt(0, _mat);
          cabObsidianInst.setMatrixAt(0, _mat);
          cabWindshieldInst.setMatrixAt(0, _mat);
          cabNacelleInst.setMatrixAt(0, _mat);
          metrics.leadCarS = kin.s;
          metrics.leadCarX = kin.x;
          metrics.leadCarZ = kin.z;
        }
        if (c === MONORAIL_SPEC.inboundCarCount - 1) {
          _euler.set(0, kin.yaw + Math.PI, 0);
          _quat.setFromEuler(_euler);
          _pos.set(kin.x, kin.y, kin.z);
          _mat.compose(_pos, _quat, _sclUnit);
          cabNoseInst.setMatrixAt(2, _mat);
          cabObsidianInst.setMatrixAt(2, _mat);
          cabWindshieldInst.setMatrixAt(2, _mat);
          cabNacelleInst.setMatrixAt(2, _mat);
          tailLampsInst.setMatrixAt(1, _mat);
        }

        // Side collector power-rail contact sparks pulsing subtly on strong musical transients
        const spkScale = drive.sparkFlash > 0.08
          ? (0.45 + 0.85 * Math.abs(Math.sin(b.time * 18.0 + c * 2.3)))
          : 0.001;
        _euler.set(0, kin.yaw, 0);
        _quat.setFromEuler(_euler);
        _scl.setScalar(spkScale);
        _pos.set(kin.x + kin.nx * 0.54 + kin.tx * 2.6, -0.44, kin.z + kin.nz * 0.54 + kin.tz * 2.6);
        _mat.compose(_pos, _quat, _scl);
        sparkInst.setMatrixAt(c * 2, _mat);

        _pos.set(kin.x + kin.nx * 0.54 - kin.tx * 2.6, -0.78, kin.z + kin.nz * 0.54 - kin.tz * 2.6);
        _mat.compose(_pos, _quat, _scl);
        sparkInst.setMatrixAt(c * 2 + 1, _mat);

        if (prevKin) {
          const midS = (prevKin.s + kin.s) * 0.5;
          const mp = evalTrackPoint(midS, -MONORAIL_SPEC.trackOffset, 0);
          _euler.set(0, mp.yaw, 0);
          _quat.setFromEuler(_euler);
          _pos.set(mp.x, mp.y, mp.z);
          _mat.compose(_pos, _quat, _sclUnit);
          trainBellowsInst.setMatrixAt(bellowSlot++, _mat);
        }

        prevKin = kin;
        carSlot++;
      }

      prevKin = null;
      for (let c = 0; c < MONORAIL_SPEC.outboundCarCount; c++) {
        const kin = computeMonorailTrainKinematics(b.simTime, c, -1);
        _euler.set(0, kin.yaw, 0);
        _quat.setFromEuler(_euler);
        _pos.set(kin.x, kin.y, kin.z);
        _mat.compose(_pos, _quat, _sclUnit);

        trainBodyInst.setMatrixAt(carSlot, _mat);
        trainSkirtInst.setMatrixAt(carSlot, _mat);
        trainWindowInst.setMatrixAt(carSlot, _mat);
        trainLiveryInst.setMatrixAt(carSlot, _mat);

        if (c === 0) {
          // Outbound index 0 is the receding rear tail cab facing +s toward camera with ruby-crimson tail lamps!
          cabNoseInst.setMatrixAt(1, _mat);
          cabObsidianInst.setMatrixAt(1, _mat);
          cabWindshieldInst.setMatrixAt(1, _mat);
          cabNacelleInst.setMatrixAt(1, _mat);
          tailLampsInst.setMatrixAt(0, _mat);
          metrics.outboundCarS = kin.s;
        }
        if (prevKin) {
          const midS = (prevKin.s + kin.s) * 0.5;
          const mp = evalTrackPoint(midS, MONORAIL_SPEC.trackOffset, 0);
          _euler.set(0, mp.yaw, 0);
          _quat.setFromEuler(_euler);
          _pos.set(mp.x, mp.y, mp.z);
          _mat.compose(_pos, _quat, _sclUnit);
          trainBellowsInst.setMatrixAt(bellowSlot++, _mat);
        }

        prevKin = kin;
        carSlot++;
      }

      trainBodyInst.instanceMatrix.needsUpdate = true;
      trainSkirtInst.instanceMatrix.needsUpdate = true;
      trainWindowInst.instanceMatrix.needsUpdate = true;
      trainLiveryInst.instanceMatrix.needsUpdate = true;
      trainBellowsInst.instanceMatrix.needsUpdate = true;
      cabNoseInst.instanceMatrix.needsUpdate = true;
      cabObsidianInst.instanceMatrix.needsUpdate = true;
      cabWindshieldInst.instanceMatrix.needsUpdate = true;
      cabNacelleInst.instanceMatrix.needsUpdate = true;
      tailLampsInst.instanceMatrix.needsUpdate = true;
      sparkInst.instanceMatrix.needsUpdate = true;
      sparkMat.opacity = clampVal(drive.sparkFlash * 0.88, 0, 0.92);

      // 3. Update Diegetic Viaduct Fascia (Warm Amber-Crimson Bass) & Station Canopy (Cyan-White Mid/Treble) LED Bars!
      const ledStats = updateMonorailSpectrumBands({
        viaductBuf: viaductBands,
        canopyBuf: canopyBands,
        audioData,
        ballistics: b,
        dt,
        simTime: b.simTime,
      });

      const eqActive = eqLineStyle !== 'off' && showEqLine !== false;
      const eqModScale = eqLineStyle === 'off' ? 0.55 : 1.0;

      // Warm amber-crimson bass pulse along concrete viaduct fascia edge (cleanly tinted by Color Tray!)
      _cBase.setRGB(0.68, 0.17, 0.08);
      _cHot.setRGB(1.98, 0.98, 0.28);
      if (rig === 2) {
        _cBase.setRGB(0.58, 0.12, 0.36);
        _cHot.setRGB(1.95, 0.46, 0.94);
      }
      if (tintStr > 0.001) {
        _cBase.lerp(_tintCol, tintStr * 0.56);
        _cHot.lerp(_tintCol, tintStr * 0.62);
      }
      const rigScale = rig === 3 ? 0.58 : 1.0;

      for (let i = 0; i < VIA_LEDS; i++) {
        const v = viaductBands[i] * eqModScale;
        const gain = (0.38 + v * 1.58 + drive.bassPulse * 0.46 * eqModScale) * rigScale;
        _cOut.copy(_cBase).lerp(_cHot, clampVal(v * 1.18, 0, 1)).multiplyScalar(gain);
        viaductLedInst.setColorAt(i * 3, _cOut);
        viaductLedInst.setColorAt(i * 3 + 1, _cOut);
        viaductLedInst.setColorAt(i * 3 + 2, _cOut);
      }
      if (viaductLedInst.instanceColor) viaductLedInst.instanceColor.needsUpdate = true;

      // Electric cyan-white midrange/treble cascade down cantilevered station canopy wing & platform soffit
      _cBase.setRGB(0.14, 0.56, 1.02);
      _cHot.setRGB(1.22, 1.94, 2.18);
      if (tintStr > 0.001) {
        _cBase.lerp(_tintCol, tintStr * 0.64);
        _cHot.lerp(_tintCol, tintStr * 0.54);
      }
      for (let i = 0; i < CANOPY_LEDS; i++) {
        const v = canopyBands[i] * eqModScale;
        const gain = (0.40 + v * 1.52 + drive.midCascade * 0.44 * eqModScale) * rigScale;
        _cOut.copy(_cBase).lerp(_cHot, clampVal(v * 1.20, 0, 1)).multiplyScalar(gain);
        canopyLedInst.setColorAt(i * 2, _cOut);
        canopyLedInst.setColorAt(i * 2 + 1, _cOut);
      }
      if (canopyLedInst.instanceColor) canopyLedInst.instanceColor.needsUpdate = true;

      // Sync station departure board spectrum & train livery accent with Color Tray & Global EQ routing
      boardScreenUniforms.uActivity.value = clampVal(drive.midCascade * 0.72 + drive.highSparkle * 0.35, 0, 1.3);
      boardScreenUniforms.uShowSpectrum.value = eqActive ? 1.0 : 0.25;
      boardScreenUniforms.uTintColor.value.copy(_tintCol);
      boardScreenUniforms.uTintStrength.value = tintStr;

      cabinWinUniforms.uCabinGlow.value = (1.44 + drive.bassPulse * 0.26 + drive.midCascade * 0.18) * (rig === 3 ? 0.75 : 1.0);
      cabinWinUniforms.uTime.value = b.simTime;
      cabinWinUniforms.uTintColor.value.copy(_tintCol);
      cabinWinUniforms.uTintStrength.value = tintStr;

      if (tintStr > 0.001) {
        trainLiveryMat.color.setHex(0x1896e8).lerp(_tintCol, tintStr * 0.68);
        trainLiveryMat.emissive.setHex(0x0c62b2).lerp(_tintCol, tintStr * 0.68);
      } else {
        trainLiveryMat.color.setHex(0x1896e8);
        trainLiveryMat.emissive.setHex(0x0c62b2);
      }

      // 4. Sync Volumetric Headlamp Cones, Railway Signals & Station Cove Pools
      coneUniforms.uIntensity.value = (0.20 + drive.headlampBoost * 0.18) * rigScale;
      leadHeadLight.intensity = (8.8 + drive.headlampBoost * 4.5) * rigScale;
      signalLampMat.color.setScalar((0.88 + drive.highSparkle * 0.42) * rigScale);
      stationLight1.intensity = (12.0 + drive.midCascade * 2.8) * rigScale;
      stationLight2.intensity = (10.5 + drive.midCascade * 2.4) * rigScale;

      // 5. Update Slow Distant Boulevard Traffic Streaks Far Below Viaduct
      for (let i = 0; i < TRAFFIC_COUNT; i++) {
        const ts = trafficSeeds[i];
        let s = ts.s0 + ts.dir * b.simTime * ts.speed;
        s = (((s + 210.0) % 230.0) + 230.0) % 230.0 - 210.0;
        const tp = evalTrackPoint(s, ts.lane, -18.25);
        _euler.set(0, tp.yaw, 0);
        _quat.setFromEuler(_euler);
        _pos.set(tp.x, tp.y, tp.z);
        _mat.compose(_pos, _quat, _sclUnit);
        trafficInst.setMatrixAt(i, _mat);
      }
      trafficInst.instanceMatrix.needsUpdate = true;

      // Gently pulse red rooftop aviation obstruction beacons
      const pulseB = 0.55 + 0.45 * Math.sin(b.simTime * 2.4);
      beaconMat.color.setRGB(2.0 + pulseB * 1.1, 0.14, 0.16);

      metrics.viaductLedMean = ledStats.viaductMean;
      metrics.canopyLedMean = ledStats.canopyMean;
      metrics.bassPulse = drive.bassPulse;
      metrics.midCascade = drive.midCascade;
      metrics.mistGlow = drive.mistGlow;

      return {
        anamorphic: 0.11 + drive.headlampBoost * 0.06,
      };
    },

    warmup(_ren, steps = 28, audioData = null, opts = {}) {
      viaductBands.fill(0.11);
      canopyBands.fill(0.12);
      const inferredEnergy = audioData ? clampVal(audioData.energy ?? audioData.rms ?? 0, 0, 1.2) : 0;
      const baseSimTime = Number.isFinite(opts?.ballistics?.simTime) ? opts.ballistics.simTime : 0.25;
      const bState = {
        energy: inferredEnergy,
        bass: audioData ? clampVal(audioData.bass ?? inferredEnergy, 0, 1.2) : 0,
        mid: audioData ? clampVal(audioData.mid ?? inferredEnergy, 0, 1.2) : 0,
        high: audioData ? clampVal(audioData.high ?? inferredEnergy, 0, 1.2) : 0,
        idleBlend: inferredEnergy < 0.04 ? 1.0 : 0.0,
        simTime: baseSimTime,
      };
      const count = Math.max(12, Math.min(64, Math.round(Number(steps) || 28)));
      for (let s = 0; s < count; s++) {
        updateMonorailSpectrumBands({
          viaductBuf: viaductBands,
          canopyBuf: canopyBands,
          audioData,
          ballistics: bState,
          dt: 1 / 48,
          simTime: baseSimTime,
        });
      }
    },

    preRender(ren, cam, ctx) {
      // Crisp per-frame half-resolution wet-platform planar reflection (clears cleanly every frame -> ZERO ghosting!)
      platformReflection.render(ren, scene, cam, platformSurfaceMesh, {
        qualityTier: ctx?.qualityTier ?? 0,
        isSoftwareGl: Boolean(ctx?.isSoftwareGl),
      });
    },

    getSceneMetrics() {
      return { ...metrics };
    },

    dispose() {
      if (scene.environment === transitEnvRT?.texture) {
        scene.environment = null;
      }
      disposables.forEach((d) => {
        try {
          d.dispose?.();
        } catch {}
      });
    },
  };
}
