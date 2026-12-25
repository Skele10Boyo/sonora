// Sonora Cinema 3D — Live Audit Pass 2: 5 Complete Ground-Up Flagship Rebuilds
// 1. cin3d-sony-turntable    — Vintage Sony PS-X75 Direct-Drive Turntable (Interactive Draggable Tonearm + UV-Locked Label)
// 2. cin3d-metro-monorail    — Elevated Metropolitan Monorail Corridor (Crisp Architecture, 5-Car Train, Zero Ghosting)
// 3. cin3d-orbital-observatory — Panoramic Orbital Observatory Deck (Unobstructed 3D PBR Earth + Cloud Shell + Clean Cupola)
// 4. cin3d-subglacial-cavern — Crystalline Subglacial Ice Cavern (Anchored Stalactites, Planar Meltwater, 32 Spectrum Columns)
// 5. cin3d-hydrothermal-vents — Hydrothermal Vents & Deep-Sea Bioluminescent Jellyfish (Ultrawide Framed, Zero Clipping/Popping)

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createDeepStarfield } from './cinema-particles.js';
import { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';

// ============================================================================
// PURE EXPORTED MATH & INVARIANT HELPERS (UNIT-TESTABLE IN NODE, ZERO DOM)
// ============================================================================

/**
 * Deterministic turntable tonearm kinematics for Sony PS-X75 geometry.
 * Platter center = (0, y, 0), radius = 3.45. Tonearm pivot = (3.72, y, -1.78).
 * normTrackPos: -0.22 = parked on armrest, 0.0 = outer lead-in groove, 1.0 = inner run-out groove.
 */
export function computeTurntableTonearmAngle(normTrackPos = 0.25) {
  const clamped = Math.max(-0.22, Math.min(1.0, Number.isFinite(Number(normTrackPos)) ? Number(normTrackPos) : 0.25));
  const isOnRecord = clamped >= -0.02;
  // Angle 0 points straight along +Z; positive yaw rotates inward over the vinyl platter
  const angleRad = clamped < 0
    ? 0.08 + ((clamped + 0.22) / 0.22) * 0.24
    : 0.32 + clamped * 0.38;
  const stylusRadius = isOnRecord ? (3.22 - clamped * 1.88) : 3.85;
  const trackIndex = isOnRecord ? Math.min(5, Math.max(1, Math.floor(clamped * 5) + 1)) : 0;
  const pitchBias = isOnRecord ? (0.985 + clamped * 0.03) : 1.0;
  return {
    normTrackPos: clamped,
    angleRad,
    stylusRadius,
    trackIndex,
    isOnRecord,
    pitchBias,
  };
}

/**
 * Exact vaulted glacial cavern ceiling height function shared by both the ice vault mesh
 * and every stalactite anchor so zero stalactites ever float or clip mid-air.
 */
export function computeSubglacialCeilingHeight(x, z) {
  const archSpan = 16.5;
  const nx = Math.max(-1.0, Math.min(1.0, x / archSpan));
  const arch = Math.sqrt(Math.max(0.02, 1.0 - nx * nx * 0.92));
  const domeBase = 2.4 + arch * 7.8;
  const ribs = Math.sin(z * 0.28 + x * 0.14) * 0.48 + Math.cos(x * 0.42 - z * 0.19) * 0.34;
  const depthDip = Math.sin(z * 0.09) * 0.55;
  return domeBase + ribs + depthDip;
}

/**
 * Exact volcanic abyssal rift seabed heightfield shared by the seabed mesh,
 * hydrothermal chimney bases, and jellyfish terrain-clearance guards.
 */
export function getAbyssTerrainHeight(x, z) {
  // Central rift valley running diagonally along Z with raised flanking volcanic ridges
  const riftCenter = Math.sin(z * 0.085) * 2.2;
  const distRift = Math.abs(x - riftCenter);
  const valleyWalls = Math.min(5.2, Math.pow(distRift * 0.155, 1.65) * 4.4);
  const crags = Math.sin(x * 0.38 + z * 0.27) * 0.52
    + Math.cos(x * 0.72 - z * 0.54) * 0.28
    + Math.sin(x * 1.35 + z * 1.15) * 0.14;
  const fissureCut = -Math.exp(-distRift * distRift * 0.38) * 0.65;
  return -3.25 + valleyWalls + crags + fissureCut;
}

/**
 * Enforces strict 3D clearance for every bioluminescent jellyfish above the seabed
 * and clear of all hydrothermal chimney silhouettes (guaranteed zero rock clipping).
 */
export function enforceJellyfishClearance(x, rawY, z, chimneys = [], minTerrainClearance = 1.75) {
  const floorY = getAbyssTerrainHeight(x, z);
  let safeY = Math.max(rawY, floorY + minTerrainClearance);
  let safeX = x;
  let safeZ = z;

  for (let i = 0; i < chimneys.length; i++) {
    const ch = chimneys[i];
    const dx = safeX - ch.x;
    const dz = safeZ - ch.z;
    const horizDist = Math.hypot(dx, dz);
    const keepOutRad = (ch.baseRadius || 1.45) + 1.35;
    if (horizDist < keepOutRad) {
      const chTop = (ch.baseY ?? getAbyssTerrainHeight(ch.x, ch.z)) + (ch.height || 4.0);
      if (safeY < chTop + 1.4) {
        if (horizDist > 0.01) {
          const push = (keepOutRad - horizDist) * 1.05;
          safeX += (dx / horizDist) * push;
          safeZ += (dz / horizDist) * push;
        } else {
          safeX += keepOutRad;
        }
        const pushedFloor = getAbyssTerrainHeight(safeX, safeZ);
        safeY = Math.max(safeY, pushedFloor + minTerrainClearance, chTop + 0.65);
      }
    }
  }

  const finalFloor = getAbyssTerrainHeight(safeX, safeZ);
  safeY = Math.max(safeY, finalFloor + minTerrainClearance);
  return {
    x: safeX,
    y: safeY,
    z: safeZ,
    clearance: safeY - finalFloor,
  };
}

/**
 * Aspect-calibrated camera framing for Hydrothermal Vents across 4:3, 16:9, 21:9, and 32:9.
 * Guarantees chimneys, glowing seabed fissures, and 3D jellyfish fill the central/lower frame
 * immediately on load instead of staring high into empty abyssal water.
 */
export function computeUltrawideAbyssCamera(aspect = 16 / 9) {
  const a = Math.max(1.0, Math.min(4.0, Number(aspect) || 16 / 9));
  const wideT = Math.max(0, Math.min(1, (a - 1.333) / (3.556 - 1.333)));
  return {
    vFovDeg: 44 - wideT * 6.0,         // 44 deg on 4:3 -> 38 deg on 32:9 so chimneys stay heroic vertically
    posY: 1.55 - wideT * 0.42,         // Low cinematic submersible eye-level looking slightly across chimneys
    posZ: 15.2 - wideT * 2.1,          // Closer on ultrawide so vertical chimney height stays commanding
    lookY: 0.35 - wideT * 0.25,        // Anchored directly on chimney vents & swimming jellyfish band
    lookZ: -4.5,
  };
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

function makeCanvasTexture(width, height, drawFn, { srgb = true, maxAniso = 8, repeatX = 1, repeatY = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  if (repeatX !== 1 || repeatY !== 1) {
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

// ============================================================================
// SCENE 1: INTERACTIVE VINTAGE SONY PS-X75 DIRECT-DRIVE STUDIO TURNTABLE
// ============================================================================
function createVinylPlatterTextures(maxAniso) {
  // Single unified 1024x1024 SRGB texture for the rotating 3D vinyl record + center label
  // Center label typography & rings are strictly UV-locked to the rotating disc geometry (ZERO drift!)
  const colorTex = makeCanvasTexture(1024, 1024, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = w * 0.495;

    ctx.fillStyle = '#07080b';
    ctx.fillRect(0, 0, w, h);

    // Subtle radial vinyl sheen base + micro-grooves + track gap shine bands
    const vinylGrad = ctx.createRadialGradient(cx, cy, R * 0.34, cx, cy, R);
    vinylGrad.addColorStop(0.0, '#0a0b0f');
    vinylGrad.addColorStop(0.18, '#13151b');
    vinylGrad.addColorStop(0.55, '#0b0c10');
    vinylGrad.addColorStop(0.92, '#14161d');
    vinylGrad.addColorStop(1.0, '#08090c');
    ctx.fillStyle = vinylGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    // Anisotropic hourglass specular highlights baked softly onto grooves
    for (let k = 0; k < 2; k++) {
      const a0 = k * Math.PI + 0.55;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a0);
      const sheen = ctx.createLinearGradient(-R, 0, R, 0);
      sheen.addColorStop(0.0, 'rgba(255,255,255,0)');
      sheen.addColorStop(0.42, 'rgba(180,205,235,0.03)');
      sheen.addColorStop(0.50, 'rgba(220,235,255,0.085)');
      sheen.addColorStop(0.58, 'rgba(180,205,235,0.03)');
      sheen.addColorStop(1.0, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(-R, -R * 0.28, R * 2, R * 0.56);
      ctx.restore();
    }

    // Concentric fine micro-grooves & glossy silent track-break bands
    const trackBreaks = [0.43, 0.56, 0.71, 0.85, 0.965];
    for (let r = R * 0.365; r < R * 0.99; r += 2.15) {
      const rn = r / R;
      const nearBreak = trackBreaks.some((tb) => Math.abs(rn - tb) < 0.011);
      ctx.strokeStyle = nearBreak ? 'rgba(205,215,230,0.16)' : (Math.sin(r * 0.9) > 0 ? 'rgba(255,255,255,0.048)' : 'rgba(0,0,0,0.34)');
      ctx.lineWidth = nearBreak ? 1.8 : 0.85;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Outer bevel lip
    ctx.strokeStyle = 'rgba(220,230,245,0.18)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, R - 2, 0, Math.PI * 2);
    ctx.stroke();

    // ---- CENTER PAPER LABEL (r = 0.345 * R) STRICTLY UV-LOCKED TO PLATTER ----
    const lblR = R * 0.345;
    const lblGrad = ctx.createRadialGradient(cx - lblR * 0.25, cy - lblR * 0.28, lblR * 0.08, cx, cy, lblR);
    lblGrad.addColorStop(0.0, '#e35b2a');
    lblGrad.addColorStop(0.45, '#be341c');
    lblGrad.addColorStop(0.84, '#7d1812');
    lblGrad.addColorStop(1.0, '#4f0e0b');
    ctx.fillStyle = lblGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, lblR, 0, Math.PI * 2);
    ctx.fill();

    // Outer cream/gold foil label borders
    ctx.strokeStyle = 'rgba(246,216,158,0.88)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, lblR - 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(246,216,158,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, lblR - 15, 0, Math.PI * 2);
    ctx.stroke();

    // Warm dark upper arc band for crisp label typography
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, lblR - 18, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(15,12,14,0.68)';
    ctx.fillRect(cx - lblR, cy - lblR, lblR * 2, lblR * 0.64);
    ctx.restore();

    // Crisp audiophile label typography (locked strictly in platter texture space!)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8e5be';
    ctx.font = '700 28px "Inter", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('SONORA', cx, cy - lblR * 0.56);

    ctx.fillStyle = 'rgba(246,216,158,0.82)';
    ctx.font = '600 13px "Inter", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('MASTER REFERENCE PRESSING', cx, cy - lblR * 0.36);

    // Side & RPM markings flanking the chrome spindle
    ctx.fillStyle = '#fdebd0';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText('33⅓ RPM', cx - lblR * 0.52, cy);
    ctx.fillText('SIDE A', cx + lblR * 0.52, cy);

    // Lower catalog typography
    ctx.fillStyle = '#fff5e4';
    ctx.font = '700 18px "Inter", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('NOCTURNE IN HI-FI', cx, cy + lblR * 0.38);

    ctx.fillStyle = 'rgba(248,229,190,0.78)';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText('DIRECT-DRIVE · QUARTZ LOCK · STEREO', cx, cy + lblR * 0.58);

    // Machined center spindle collar shadow
    ctx.fillStyle = '#121318';
    ctx.beginPath();
    ctx.arc(cx, cy, lblR * 0.145, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,210,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }, { srgb: true, maxAniso });

  // Stroboscope speed-check dot band around the die-cast platter rim
  const strobeTex = makeCanvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#20242c';
    ctx.fillRect(0, 0, w, h);
    // Brushed metallic upper & lower trim
    ctx.fillStyle = '#8b93a0';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, h - 18, w, 18);
    // 4 precision rows of machined stroboscope dots (33/45 RPM @ 50/60Hz)
    const rows = [
      { y: 34, count: 72, r: 4.4 },
      { y: 54, count: 90, r: 3.4 },
      { y: 74, count: 108, r: 3.1 },
      { y: 94, count: 120, r: 2.7 },
    ];
    for (const row of rows) {
      for (let i = 0; i < row.count; i++) {
        const x = ((i + 0.5) / row.count) * w;
        ctx.fillStyle = '#d8dee8';
        ctx.beginPath();
        ctx.arc(x, row.y, row.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, { srgb: true, maxAniso });

  // Sony PS-X75 brushed-metal silkscreen control deck plate
  const deckTex = makeCanvasTexture(1024, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#2a2f38');
    grad.addColorStop(0.5, '#1e222a');
    grad.addColorStop(1, '#171a21');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Fine horizontal brushed anodized aluminum micro-streaks
    for (let y = 0; y < h; y += 2) {
      const a = 0.015 + ((y * 17) % 13) * 0.0022;
      ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.4})`;
      ctx.fillRect(0, y, w, 1);
    }

    // Subtle hairline border inlay
    ctx.strokeStyle = 'rgba(210,220,235,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    // Crisp Sony PS-X75 Biotracer silkscreen badge bottom-left
    ctx.fillStyle = '#e5ebf4';
    ctx.font = '700 30px "Times New Roman", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('SONY', 46, h - 54);
    ctx.fillStyle = 'rgba(205,216,232,0.75)';
    ctx.font = '600 13px "Inter", Arial, sans-serif';
    ctx.fillText('PS-X75  DIRECT DRIVE  BIOTRACER  QUARTZ LOCK', 148, h - 57);

    // Right control cluster silkscreen labels
    ctx.fillStyle = 'rgba(215,225,240,0.68)';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText('PITCH CONTROL', w - 210, 128);
    ctx.fillText('+8%     0     -8%', w - 210, 326);
    ctx.fillText('33       45      START/STOP', w - 280, h - 56);
    ctx.fillText('QUARTZ LOCK', 54, 68);
  }, { srgb: true, maxAniso });

  return { colorTex, strobeTex, deckTex };
}

export function buildSonyTurntableScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  scene.background = new THREE.Color(0x090b10);
  scene.fog = new THREE.FogExp2(0x090b10, 0.018);
  scene.environment = library.envRT.texture;

  // Warm studio desk & architectural wall backdrop so 32:9 ultrawide looks like an editorial hi-fi studio
  const deskGeo = track(new THREE.PlaneGeometry(64, 42));
  const deskMat = track(new THREE.MeshStandardMaterial({
    color: 0x171416,
    roughness: 0.68,
    metalness: 0.10,
    ...(library.basalt?.normalMap ? { normalMap: library.basalt.normalMap } : {}),
    normalScale: new THREE.Vector2(0.05, 0.05),
  }));
  const desk = new THREE.Mesh(deskGeo, deskMat);
  desk.rotation.x = -Math.PI * 0.5;
  desk.position.y = -0.96;
  scene.add(desk);

  // Subtle dark-walnut studio acoustic slats along rear backdrop
  const slatGeo = track(new THREE.BoxGeometry(0.42, 16, 0.35));
  const slatMat = track(new THREE.MeshStandardMaterial({
    color: 0x1b1410,
    roughness: 0.65,
    metalness: 0.12,
  }));
  const slatCount = 34;
  const slats = new THREE.InstancedMesh(slatGeo, slatMat, slatCount);
  const _m = new THREE.Matrix4();
  for (let i = 0; i < slatCount; i++) {
    _m.makeTranslation((i - (slatCount - 1) * 0.5) * 0.92, 6.2, -9.8);
    slats.setMatrixAt(i, _m);
  }
  slats.instanceMatrix.needsUpdate = true;
  scene.add(slats);

  // ---- SONY PS-X75 DIRECT-DRIVE DECK GROUP ----
  const deckGroup = new THREE.Group();
  // Shift platter slightly left of center on wide chassis so right-wing tonearm + pitch controls balance 16:9..32:9
  deckGroup.position.set(0.0, 0.0, 0.0);
  scene.add(deckGroup);

  const { colorTex, strobeTex, deckTex } = createVinylPlatterTextures(maxAniso);
  track(colorTex);
  track(strobeTex);
  track(deckTex);

  // Plinth lower walnut & satin-obsidian body
  const plinthBaseGeo = track(new THREE.BoxGeometry(11.6, 0.66, 8.6));
  const walnutMat = track(new THREE.MeshStandardMaterial({
    color: 0x2d1e15,
    roughness: 0.44,
    metalness: 0.08,
    envMapIntensity: 0.7,
  }));
  const plinthBase = new THREE.Mesh(plinthBaseGeo, walnutMat);
  plinthBase.position.set(0.85, -0.44, 0.0);
  deckGroup.add(plinthBase);

  // Upper chamfered anodized aluminum top plate with Sony PS-X75 silkscreen
  const topPlateGeo = track(new THREE.BoxGeometry(11.15, 0.24, 8.18));
  const deckTopMat = track(new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.34,
    metalness: 0.72,
    envMapIntensity: 1.05,
  }));
  const deckSideMat = track(new THREE.MeshStandardMaterial({
    color: 0x232730,
    roughness: 0.30,
    metalness: 0.82,
    envMapIntensity: 1.1,
  }));
  const topPlate = new THREE.Mesh(topPlateGeo, [
    deckSideMat, deckSideMat, deckTopMat, deckSideMat, deckSideMat, deckSideMat,
  ]);
  topPlate.position.set(0.85, 0.0, 0.0);
  deckGroup.add(topPlate);

  // 4 Machined chrome + rubber isolation feet (1 InstancedMesh)
  const footGeo = track(new THREE.CylinderGeometry(0.48, 0.56, 0.22, 24));
  const footMat = track(new THREE.MeshStandardMaterial({ color: 0x626a76, roughness: 0.28, metalness: 0.85 }));
  const feet = new THREE.InstancedMesh(footGeo, footMat, 4);
  const footCoords = [[-4.1, -0.84, -3.5], [5.8, -0.84, -3.5], [-4.1, -0.84, 3.5], [5.8, -0.84, 3.5]];
  footCoords.forEach(([fx, fy, fz], idx) => {
    _m.makeTranslation(fx, fy, fz);
    feet.setMatrixAt(idx, _m);
  });
  feet.instanceMatrix.needsUpdate = true;
  deckGroup.add(feet);

  // ---- PLATTER & UV-LOCKED VINYL ASSEMBLY (CENTERED AT x = -0.55, z = -0.05) ----
  const PLATTER_X = -0.55;
  const PLATTER_Z = -0.05;
  const PLATTER_TOP_Y = 0.45;

  const platterGroup = new THREE.Group();
  platterGroup.position.set(PLATTER_X, 0.14, PLATTER_Z);
  deckGroup.add(platterGroup);

  // Die-cast aluminum strobe platter base (beveled rim with stroboscope dots!)
  const aluPlatterGeo = track(new THREE.CylinderGeometry(3.48, 3.64, 0.28, 96, 1, false));
  const aluRimMat = track(new THREE.MeshStandardMaterial({
    map: strobeTex,
    roughness: 0.26,
    metalness: 0.88,
    envMapIntensity: 1.2,
  }));
  const aluTopMat = track(new THREE.MeshStandardMaterial({
    color: 0x16181e,
    roughness: 0.58,
    metalness: 0.25,
  }));
  const aluPlatter = new THREE.Mesh(aluPlatterGeo, [aluRimMat, aluTopMat, aluTopMat]);
  aluPlatter.position.y = 0.14;
  platterGroup.add(aluPlatter);

  // Rotating 3D Vinyl Record Disc with strictly UV-locked 1024x1024 center label & grooves
  const vinylGeo = track(new THREE.CylinderGeometry(3.42, 3.42, 0.048, 96));
  const vinylTopMat = track(new THREE.MeshStandardMaterial({
    map: colorTex,
    roughness: 0.24,
    metalness: 0.18,
    envMapIntensity: 1.35,
  }));
  const vinylEdgeMat = track(new THREE.MeshStandardMaterial({
    color: 0x0a0b0e,
    roughness: 0.35,
    metalness: 0.2,
  }));
  const vinylDisc = new THREE.Mesh(vinylGeo, [vinylEdgeMat, vinylTopMat, vinylEdgeMat]);
  vinylDisc.position.y = 0.305;
  platterGroup.add(vinylDisc);

  // Precision machined chrome center spindle (strictly coaxial at local (0, y, 0) — NEVER detaches!)
  const chromeMat = track(new THREE.MeshStandardMaterial({
    color: 0xe6ecf5,
    roughness: 0.12,
    metalness: 0.96,
    envMapIntensity: 1.45,
  }));
  const spindleGeo = track(new THREE.CylinderGeometry(0.085, 0.11, 0.42, 24));
  const spindle = new THREE.Mesh(spindleGeo, chromeMat);
  spindle.position.y = 0.46;
  platterGroup.add(spindle);
  const spindleCapGeo = track(new THREE.SphereGeometry(0.085, 16, 12));
  const spindleCap = new THREE.Mesh(spindleCapGeo, chromeMat);
  spindleCap.position.y = 0.67;
  platterGroup.add(spindleCap);

  // Illuminated Amber/Ruby Stroboscope Illuminator Tower (front-left of platter rim)
  const strobeHousingGeo = track(new THREE.BoxGeometry(0.56, 0.32, 0.72));
  const darkMetalMat = track(new THREE.MeshStandardMaterial({
    color: 0x1b1e25,
    roughness: 0.32,
    metalness: 0.80,
  }));
  const strobeTower = new THREE.Mesh(strobeHousingGeo, darkMetalMat);
  strobeTower.position.set(PLATTER_X - 3.35, 0.26, PLATTER_Z + 2.18);
  strobeTower.rotation.y = 0.52;
  deckGroup.add(strobeTower);

  const strobeLampGeo = track(new THREE.BoxGeometry(0.24, 0.12, 0.12));
  const strobeLampMat = track(new THREE.MeshStandardMaterial({
    color: 0xff4c18,
    emissive: 0xff5a1f,
    emissiveIntensity: 3.2,
    roughness: 0.18,
  }));
  const strobeLamp = new THREE.Mesh(strobeLampGeo, strobeLampMat);
  strobeLamp.position.set(PLATTER_X - 3.12, 0.28, PLATTER_Z + 2.02);
  strobeLamp.rotation.y = 0.52;
  deckGroup.add(strobeLamp);

  const strobeLight = new THREE.PointLight(0xff6228, 3.2, 5.2, 2.0);
  strobeLight.position.set(PLATTER_X - 2.95, 0.36, PLATTER_Z + 1.85);
  deckGroup.add(strobeLight);

  // ---- FLANKING STUDIO DECK CONTROLS (REVEALED ON 16:9 / 21:9 / 32:9) ----
  // Quartz-Lock LED jewel (top-left of deck)
  const quartzLedGeo = track(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 18));
  const quartzLedMat = track(new THREE.MeshStandardMaterial({
    color: 0x20f090,
    emissive: 0x16e886,
    emissiveIntensity: 2.6,
    roughness: 0.15,
  }));
  const quartzLed = new THREE.Mesh(quartzLedGeo, quartzLedMat);
  quartzLed.position.set(-3.88, 0.14, -3.12);
  deckGroup.add(quartzLed);

  // Pitch Fader Recessed Track & Machined Slider Cap (far right wing)
  const pitchTrackGeo = track(new THREE.BoxGeometry(0.22, 0.06, 2.65));
  const pitchTrack = new THREE.Mesh(pitchTrackGeo, darkMetalMat);
  pitchTrack.position.set(5.15, 0.13, 0.45);
  deckGroup.add(pitchTrack);

  const pitchKnobGeo = track(new THREE.BoxGeometry(0.46, 0.18, 0.36));
  const pitchKnob = new THREE.Mesh(pitchKnobGeo, chromeMat);
  pitchKnob.position.set(5.15, 0.22, 0.45);
  deckGroup.add(pitchKnob);

  // 33 / 45 RPM + START/STOP recessed machined metallic Sony tactile switches with slim status LED pips
  const btnBezelGeo = track(new THREE.BoxGeometry(0.74, 0.05, 0.50));
  const btnGeo = track(new THREE.BoxGeometry(0.64, 0.09, 0.40));
  const btnLedGeo = track(new THREE.BoxGeometry(0.32, 0.032, 0.06));
  const btnMetalMat = track(new THREE.MeshStandardMaterial({
    color: 0x3b4250,
    roughness: 0.24,
    metalness: 0.86,
    envMapIntensity: 1.35,
  }));
  const btnStartMetalMat = track(new THREE.MeshStandardMaterial({
    color: 0x4b5362,
    roughness: 0.20,
    metalness: 0.88,
    envMapIntensity: 1.45,
  }));
  const btn33Mat = track(new THREE.MeshStandardMaterial({
    color: 0x9ef0ff,
    emissive: 0x20d4ff,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  }));
  const btn45Mat = track(new THREE.MeshStandardMaterial({
    color: 0x263242,
    emissive: 0x0b1c2c,
    emissiveIntensity: 0.22,
    roughness: 0.30,
  }));
  const btnStartMat = track(new THREE.MeshStandardMaterial({
    color: 0xffd6a0,
    emissive: 0xff8a24,
    emissiveIntensity: 2.1,
    roughness: 0.15,
  }));
  const addSwitch = (x, w, bodyMat, ledMat) => {
    const bezel = new THREE.Mesh(w > 0.8 ? track(new THREE.BoxGeometry(1.02, 0.05, 0.56)) : btnBezelGeo, darkMetalMat);
    bezel.position.set(x, 0.115, 3.22);
    const cap = new THREE.Mesh(w > 0.8 ? track(new THREE.BoxGeometry(0.92, 0.095, 0.46)) : btnGeo, bodyMat);
    cap.position.set(x, 0.148, 3.22);
    const led = new THREE.Mesh(btnLedGeo, ledMat);
    led.position.set(x, 0.198, 3.06);
    deckGroup.add(bezel, cap, led);
  };
  addSwitch(3.42, 0.68, btnMetalMat, btn33Mat);
  addSwitch(4.28, 0.68, btnMetalMat, btn45Mat);
  addSwitch(5.32, 0.95, btnStartMetalMat, btnStartMat);

  // Tonearm Rest Post
  const restPostGeo = track(new THREE.CylinderGeometry(0.06, 0.08, 0.62, 16));
  const restPost = new THREE.Mesh(restPostGeo, darkMetalMat);
  restPost.position.set(3.48, 0.40, 0.55);
  deckGroup.add(restPost);

  // ---- INTERACTIVE DRAGGABLE 3D S-SHAPED TONEARM & CARTRIDGE ASSEMBLY ----
  const TONEARM_PIVOT_X = PLATTER_X + 3.88; // 3.33
  const TONEARM_PIVOT_Z = PLATTER_Z - 1.92; // -1.97

  // Stationary machined gimbal plinth ring
  const gimbalBaseGeo = track(new THREE.CylinderGeometry(0.88, 1.02, 0.26, 36));
  const gimbalBase = new THREE.Mesh(gimbalBaseGeo, darkMetalMat);
  gimbalBase.position.set(TONEARM_PIVOT_X, 0.24, TONEARM_PIVOT_Z);
  deckGroup.add(gimbalBase);

  const gimbalRingGeo = track(new THREE.TorusGeometry(0.62, 0.055, 16, 32));
  const gimbalRing = new THREE.Mesh(gimbalRingGeo, chromeMat);
  gimbalRing.rotation.x = Math.PI * 0.5;
  gimbalRing.position.set(TONEARM_PIVOT_X, 0.39, TONEARM_PIVOT_Z);
  deckGroup.add(gimbalRing);

  // Anti-skate dial knob beside gimbal
  const antiSkateGeo = track(new THREE.CylinderGeometry(0.20, 0.22, 0.18, 24));
  const antiSkate = new THREE.Mesh(antiSkateGeo, chromeMat);
  antiSkate.position.set(TONEARM_PIVOT_X + 0.92, 0.26, TONEARM_PIVOT_Z + 0.34);
  deckGroup.add(antiSkate);

  // Pivoting Tonearm Yaw Group -> Cue-Lift Pitch Group
  const tonearmYawGroup = new THREE.Group();
  tonearmYawGroup.position.set(TONEARM_PIVOT_X, 0.62, TONEARM_PIVOT_Z);
  deckGroup.add(tonearmYawGroup);

  const tonearmPitchGroup = new THREE.Group();
  tonearmYawGroup.add(tonearmPitchGroup);

  // Gimbal yoke housing
  const yokeGeo = track(new THREE.CylinderGeometry(0.28, 0.32, 0.42, 24));
  const yoke = new THREE.Mesh(yokeGeo, chromeMat);
  tonearmPitchGroup.add(yoke);

  // Rear counterweight + calibrated tracking force ring (along -Z in tonearm local frame)
  const cwShaftGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 16));
  const cwShaft = new THREE.Mesh(cwShaftGeo, chromeMat);
  cwShaft.rotation.x = Math.PI * 0.5;
  cwShaft.position.set(0, 0.04, -0.58);
  tonearmPitchGroup.add(cwShaft);

  const cwGeo = track(new THREE.CylinderGeometry(0.28, 0.28, 0.56, 28));
  const cw = new THREE.Mesh(cwGeo, darkMetalMat);
  cw.rotation.x = Math.PI * 0.5;
  cw.position.set(0, 0.04, -0.78);
  tonearmPitchGroup.add(cw);

  const cwRingGeo = track(new THREE.CylinderGeometry(0.295, 0.295, 0.12, 28));
  const cwRing = new THREE.Mesh(cwRingGeo, chromeMat);
  cwRing.rotation.x = Math.PI * 0.5;
  cwRing.position.set(0, 0.04, -0.56);
  tonearmPitchGroup.add(cwRing);

  // Sculpted S-Shaped Chrome Tonearm Tube extending along +Z and curving inward (-X) toward the vinyl groove
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.04, 0.0),
    new THREE.Vector3(0.14, 0.04, 1.15),
    new THREE.Vector3(0.06, 0.03, 2.30),
    new THREE.Vector3(-0.32, -0.02, 3.35),
    new THREE.Vector3(-0.68, -0.06, 4.02),
  ]);
  const armTubeGeo = track(new THREE.TubeGeometry(armCurve, 40, 0.052, 14, false));
  const armTube = new THREE.Mesh(armTubeGeo, chromeMat);
  tonearmPitchGroup.add(armTube);

  // Angled Headshell + Moving-Coil Cartridge + Glowing Stylus Tip
  const headshellGroup = new THREE.Group();
  headshellGroup.position.set(-0.74, -0.08, 4.14);
  headshellGroup.rotation.y = -0.34;
  tonearmPitchGroup.add(headshellGroup);

  const hsBodyGeo = track(new THREE.BoxGeometry(0.32, 0.11, 0.72));
  const hsBody = new THREE.Mesh(hsBodyGeo, darkMetalMat);
  headshellGroup.add(hsBody);

  // Finger lift handle on headshell
  const liftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.16, 0.02, 0.08),
    new THREE.Vector3(0.42, 0.04, 0.12),
    new THREE.Vector3(0.50, 0.16, 0.24),
  ]);
  const liftGeo = track(new THREE.TubeGeometry(liftCurve, 12, 0.024, 8, false));
  const liftMesh = new THREE.Mesh(liftGeo, chromeMat);
  headshellGroup.add(liftMesh);

  // Gold-anodized moving-coil cartridge & glowing ruby/amber stylus pinpoint
  const cartGeo = track(new THREE.BoxGeometry(0.24, 0.15, 0.42));
  const cartMat = track(new THREE.MeshStandardMaterial({
    color: 0xd9a84e,
    roughness: 0.24,
    metalness: 0.88,
  }));
  const cart = new THREE.Mesh(cartGeo, cartMat);
  cart.position.set(0, -0.10, 0.06);
  headshellGroup.add(cart);

  const stylusGlowGeo = track(new THREE.SphereGeometry(0.042, 12, 12));
  const stylusGlowMat = track(new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: 0xff9838,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  }));
  const stylusTip = new THREE.Mesh(stylusGlowGeo, stylusGlowMat);
  stylusTip.position.set(0, -0.185, 0.18);
  headshellGroup.add(stylusTip);

  // Invisible generous raycast hit proxy along tonearm + headshell so dragging feels effortless!
  const hitProxyGeo = track(new THREE.BoxGeometry(1.45, 0.9, 4.9));
  const hitProxyMat = track(new THREE.MeshBasicMaterial({ visible: false }));
  const tonearmHitProxy = new THREE.Mesh(hitProxyGeo, hitProxyMat);
  tonearmHitProxy.position.set(-0.35, 0.0, 2.35);
  tonearmPitchGroup.add(tonearmHitProxy);

  // ---- STUDIO THREE-POINT LIGHTING RIG ----
  const keyLight = new THREE.DirectionalLight(0xfff3e0, 3.15);
  keyLight.position.set(-6.5, 11.5, 7.5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x88c4ff, 1.95);
  rimLight.position.set(9.5, 6.2, -7.5);
  scene.add(rimLight);

  const warmFill = new THREE.PointLight(0xffb46a, 2.15, 24, 1.6);
  warmFill.position.set(4.5, 4.4, 6.2);
  scene.add(warmFill);

  const hemiLight = new THREE.HemisphereLight(0xdce8f8, 0x221916, 0.72);
  scene.add(hemiLight);

  // ---- INTERACTIVE DRAG STATE & RAY-PLANE SOLVER (ZERO PER-FRAME ALLOCS) ----
  let targetTrackNorm = 0.28;
  let currentTrackNorm = 0.28;
  let currentCueLift = 0.0;
  let isDraggingArm = false;
  let platterRotY = 0.42;

  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PLATTER_TOP_Y);
  const _hitPt = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();

  function pointerToNdc(e, canvas) {
    const rect = canvas.getBoundingClientRect();
    _ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    _ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  function updateTargetTrackFromRay(camera) {
    if (_raycaster.ray.intersectPlane(_dragPlane, _hitPt)) {
      const dx = _hitPt.x - TONEARM_PIVOT_X;
      const dz = _hitPt.z - TONEARM_PIVOT_Z;
      // Angle around pivot (+Z is 0, rotating inward toward -X gives positive angle)
      const rawAngle = Math.atan2(-dx, dz);
      // Map [0.08 .. 0.70] rad -> [-0.22 .. 1.0]
      const norm = rawAngle < 0.32
        ? -0.22 + ((rawAngle - 0.08) / 0.24) * 0.22
        : (rawAngle - 0.32) / 0.38;
      targetTrackNorm = Math.max(-0.22, Math.min(1.0, norm));
    }
  }

  const initArm = computeTurntableTonearmAngle(currentTrackNorm);
  tonearmYawGroup.rotation.y = -initArm.angleRad;

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 35,
    initialTime: 2.2,
    exposure: 1.04,
    chromatic: 0.0005,
    vignette: 0.22,
    grain: 0.010,
    anamorphic: 0.06,
    anamorphicTint: 0xffb878,
    bloom: { threshold: 1.42, strength: 0.30, radius: 0.32 },
    cameraConfig: {
      baseDist: 14.4,
      heroHalfWidth: 5.5,
      margin: 1.12,
      minFactor: 0.90,
      maxFactor: 1.48,
    },
    onPointerHover(e, camera, canvas) {
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObject(tonearmHitProxy, false);
      return hits.length > 0 ? 'tonearm' : null;
    },
    onPointerDown(e, camera, canvas) {
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObject(tonearmHitProxy, false);
      if (hits.length > 0) {
        isDraggingArm = true;
        updateTargetTrackFromRay(camera);
        return true; // Capture drag exclusively for tonearm!
      }
      return false;
    },
    onPointerMove(e, camera, canvas) {
      if (!isDraggingArm) return;
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      updateTargetTrackFromRay(camera);
    },
    onPointerUp() {
      isDraggingArm = false;
    },
    onAction(action, payload) {
      if (action === 'dragTonearm') {
        const nextNorm = Math.max(-0.22, Math.min(1.0, Number(payload) || 0));
        targetTrackNorm = nextNorm;
        currentTrackNorm = nextNorm;
        const arm = computeTurntableTonearmAngle(currentTrackNorm);
        tonearmYawGroup.rotation.y = -arm.angleRad;
        tonearmPitchGroup.rotation.x = 0.0;
        pitchKnob.position.z = 0.45 + (currentTrackNorm - 0.35) * 1.1;
        return this.getSceneMetrics();
      }
      return null;
    },
    getSceneMetrics() {
      const arm = computeTurntableTonearmAngle(currentTrackNorm);
      return {
        tonearmAngle: Number(arm.angleRad.toFixed(4)),
        trackProgress: Number(currentTrackNorm.toFixed(4)),
        trackIndex: arm.trackIndex,
        isOnRecord: arm.isOnRecord,
        isDraggingArm,
        labelLockedToUv: true,
        rpm: arm.isOnRecord ? Number((33.33 * arm.pitchBias).toFixed(2)) : 0,
      };
    },
    update({ ballistics: b, camera, adaptiveDist, yaw, pitch, aspect, dt, stageRig }) {
      const safeDt = Math.max(0.001, Math.min(0.06, dt || 1 / 60));

      // Gentle automatic groove tracking while playing when not actively dragging
      if (!isDraggingArm && currentTrackNorm >= 0) {
        targetTrackNorm = Math.min(0.98, targetTrackNorm + safeDt * 0.0018);
      }

      // Damped mechanical spring response on tonearm pivot & cue-lift
      const armDamp = 1 - Math.exp(-safeDt * (isDraggingArm ? 16.0 : 9.0));
      currentTrackNorm += (targetTrackNorm - currentTrackNorm) * armDamp;
      const cueGoal = isDraggingArm ? 0.14 : (currentTrackNorm < 0 ? 0.06 : 0.0);
      currentCueLift += (cueGoal - currentCueLift) * (1 - Math.exp(-safeDt * 12.0));

      const arm = computeTurntableTonearmAngle(currentTrackNorm);
      // Negative Y rotation swings the +Z arm inward toward -X (over the vinyl platter)
      tonearmYawGroup.rotation.y = -arm.angleRad;
      tonearmPitchGroup.rotation.x = -currentCueLift;

      // Authentic 33 1/3 RPM platter rotation (3.49 rad/s) — never sped up erratically by FFT!
      const omega = arm.isOnRecord ? (3.4906 * arm.pitchBias) : 0.45;
      platterRotY = (platterRotY - omega * safeDt) % (Math.PI * 2);
      platterGroup.rotation.y = platterRotY;

      // Stroboscope amber/ruby pulse synchronized to platter strobe dots + subtle audio warmth
      const strobePulse = 0.85 + 0.25 * Math.sin(b.time * 32.0) + b.bass * 0.35;
      strobeLampMat.emissiveIntensity = (2.6 + strobePulse * 0.9) * (stageRig === 3 ? 0.75 : 1.0);
      strobeLight.intensity = 2.6 + strobePulse * 0.9;

      // Stylus groove shimmer & pitch slider reflection
      stylusGlowMat.emissiveIntensity = arm.isOnRecord
        ? (1.6 + b.energy * 1.6 + b.high * 0.8)
        : 0.35;
      quartzLedMat.emissiveIntensity = 2.2 + b.mid * 0.9;
      btn33Mat.emissiveIntensity = 1.15 + b.bass * 0.65;
      pitchKnob.position.z = 0.45 + (currentTrackNorm - 0.35) * 1.1;

      // Stage lighting rig modulation
      keyLight.intensity = stageRig === 3 ? 1.35 : stageRig === 1 ? 2.95 : 2.55;
      rimLight.color.setHex(stageRig === 2 ? 0x2de0ff : 0x78b8ff);
      warmFill.color.setHex(stageRig === 2 ? 0xff429c : 0xffa458);

      // Aspect-smart studio bench framing:
      // Narrow / 4:3 focuses heroically on the platter & tonearm; 16:9..32:9 shifts gently right to showcase full deck controls!
      const wideFactor = Math.max(0, Math.min(1, (aspect - 1.32) / 1.15));
      const lookX = -0.05 + wideFactor * 0.72;
      const lookZ = 0.15;
      const dist = adaptiveDist * (1.0 - wideFactor * 0.12);
      const elevPitch = Math.max(0.42, Math.min(1.18, 0.78 + pitch * 0.42));
      const azimYaw = Math.max(-0.68, Math.min(0.68, 0.06 + yaw * 0.55));

      const cosP = Math.cos(elevPitch);
      camera.position.set(
        lookX + Math.sin(azimYaw) * cosP * dist,
        Math.sin(elevPitch) * dist,
        lookZ + Math.cos(azimYaw) * cosP * dist
      );
      _lookTarget.set(lookX, 0.18, lookZ);
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 2: ELEVATED METROPOLITAN MONORAIL / SUBWAY CORRIDOR (ZERO GHOSTING)
// ============================================================================
export function buildMetroMonorailScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  // Deep atmospheric twilight indigo sky & clean exponential distance fog (zero feedback ghosting!)
  scene.background = new THREE.Color(0x070c19);
  scene.fog = new THREE.FogExp2(0x081022, 0.0098);
  scene.environment = library.envRT.texture;

  // Twilight horizon dome shader (deep zenith indigo -> slate-violet city horizon haze)
  const skyGeo = track(new THREE.SphereGeometry(240, 32, 20));
  const skyMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uEnergy: { value: 0.2 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 zenith = vec3(0.015, 0.025, 0.062);
        vec3 midSky = vec3(0.042, 0.072, 0.148);
        vec3 horizon = vec3(0.11, 0.14, 0.24) + vec3(0.05, 0.025, 0.035) * (0.4 + uEnergy * 0.4);
        vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.26, h));
        col = mix(col, zenith, smoothstep(0.24, 0.82, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Procedural metropolitan facade window texture for flanking twilight skyline towers
  const facadeTex = track(makeCanvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#0d1322';
    ctx.fillRect(0, 0, w, h);
    const rng = mulberry32(4207);
    const cols = 8;
    const rows = 28;
    const cw = w / cols;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = rng();
        if (p > 0.62) {
          const warm = rng() > 0.35;
          ctx.fillStyle = warm
            ? `rgba(255, ${185 + Math.floor(rng() * 45)}, ${115 + Math.floor(rng() * 55)}, ${0.42 + rng() * 0.45})`
            : `rgba(130, 205, 255, ${0.35 + rng() * 0.40})`;
          ctx.fillRect(c * cw + 4, r * rh + 4, cw - 8, rh - 8);
        } else {
          ctx.fillStyle = 'rgba(24, 34, 54, 0.65)';
          ctx.fillRect(c * cw + 4, r * rh + 4, cw - 8, rh - 8);
        }
      }
    }
  }, { srgb: true, maxAniso, repeatX: 1, repeatY: 2 }));

  // ---- ELEVATED CONCRETE VIADUCT GUIDEWAY + PARALLEL STEEL RAILS ----
  const VIADUCT_LEN = 210;
  const concreteMat = track(new THREE.MeshStandardMaterial({
    color: 0x485262,
    roughness: 0.72,
    metalness: 0.12,
    ...(library.basalt?.normalMap ? { normalMap: library.basalt.normalMap } : {}),
    normalScale: new THREE.Vector2(0.16, 0.16),
  }));
  const darkSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x262d3a,
    roughness: 0.38,
    metalness: 0.84,
  }));
  const railSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0xc2ccd8,
    roughness: 0.18,
    metalness: 0.94,
    envMapIntensity: 1.5,
  }));

  // Main elevated viaduct deck (dual track corridor)
  const deckGeo = track(new THREE.BoxGeometry(9.2, 1.15, VIADUCT_LEN));
  const deckMesh = new THREE.Mesh(deckGeo, concreteMat);
  deckMesh.position.set(0, -0.58, -78);
  scene.add(deckMesh);

  // Concrete side parapet walls + central guideway divider
  const parapetGeo = track(new THREE.BoxGeometry(0.48, 0.86, VIADUCT_LEN));
  const parapetL = new THREE.Mesh(parapetGeo, concreteMat);
  parapetL.position.set(-4.45, 0.38, -78);
  const parapetR = new THREE.Mesh(parapetGeo, concreteMat);
  parapetR.position.set(4.45, 0.38, -78);
  const centerCurb = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 0.36, VIADUCT_LEN)), concreteMat);
  centerCurb.position.set(0.0, 0.18, -78);
  scene.add(parapetL, parapetR, centerCurb);

  // 4 gleaming brushed-steel rails (2 per track)
  const railGeo = track(new THREE.BoxGeometry(0.14, 0.16, VIADUCT_LEN));
  const railXs = [-3.05, -1.55, 1.55, 3.05];
  railXs.forEach((rx) => {
    const rail = new THREE.Mesh(railGeo, railSteelMat);
    rail.position.set(rx, 0.08, -78);
    scene.add(rail);
  });

  // Architectural T-Pylons supporting the viaduct (1 InstancedMesh)
  const pylonCount = 18;
  const pylonGeo = track(new THREE.BoxGeometry(1.85, 16.0, 1.65));
  const pylons = new THREE.InstancedMesh(pylonGeo, concreteMat, pylonCount);
  const _m = new THREE.Matrix4();
  for (let i = 0; i < pylonCount; i++) {
    _m.makeTranslation(0, -9.15, 14 - i * 11.5);
    pylons.setMatrixAt(i, _m);
  }
  pylons.instanceMatrix.needsUpdate = true;
  scene.add(pylons);

  // Overhead steel catenary portal gantries (posts + crossbeams in 2 InstancedMeshes)
  const gantryCount = 16;
  const postGeo = track(new THREE.BoxGeometry(0.28, 6.2, 0.32));
  const posts = new THREE.InstancedMesh(postGeo, darkSteelMat, gantryCount * 2);
  const beamGeo = track(new THREE.BoxGeometry(10.0, 0.34, 0.36));
  const beams = new THREE.InstancedMesh(beamGeo, darkSteelMat, gantryCount);
  const lampGeo = track(new THREE.BoxGeometry(1.15, 0.10, 0.24));
  const gantryLampMat = track(new THREE.MeshStandardMaterial({
    color: 0xdff4ff,
    emissive: 0x8ad4ff,
    emissiveIntensity: 2.3,
    roughness: 0.2,
  }));
  const gantryLamps = new THREE.InstancedMesh(lampGeo, gantryLampMat, gantryCount * 2);

  for (let i = 0; i < gantryCount; i++) {
    const gz = 10 - i * 12.2;
    _m.makeTranslation(-4.72, 3.1, gz);
    posts.setMatrixAt(i * 2, _m);
    _m.makeTranslation(4.72, 3.1, gz);
    posts.setMatrixAt(i * 2 + 1, _m);
    _m.makeTranslation(0, 6.08, gz);
    beams.setMatrixAt(i, _m);
    _m.makeTranslation(-2.3, 5.88, gz);
    gantryLamps.setMatrixAt(i * 2, _m);
    _m.makeTranslation(2.3, 5.88, gz);
    gantryLamps.setMatrixAt(i * 2 + 1, _m);
  }
  posts.instanceMatrix.needsUpdate = true;
  beams.instanceMatrix.needsUpdate = true;
  gantryLamps.instanceMatrix.needsUpdate = true;
  scene.add(posts, beams, gantryLamps);

  // Suspended overhead catenary power lines
  const wireGeo = track(new THREE.BoxGeometry(0.035, 0.035, VIADUCT_LEN));
  const wireL = new THREE.Mesh(wireGeo, darkSteelMat);
  wireL.position.set(-2.3, 5.55, -78);
  const wireR = new THREE.Mesh(wireGeo, darkSteelMat);
  wireR.position.set(2.3, 5.55, -78);
  scene.add(wireL, wireR);

  // ---- DIEGETIC AUDIO-REACTIVE VIADUCT EDGE SAFETY LED STRIPS (24 SEGMENTS PER SIDE) ----
  const LED_SEGMENTS = 24;
  const ledSegGeo = track(new THREE.BoxGeometry(0.10, 0.14, 3.8));
  const ledSegMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x26c6ff,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  }));
  const ledStrips = new THREE.InstancedMesh(ledSegGeo, ledSegMat, LED_SEGMENTS * 2);
  const _ledColor = new THREE.Color();
  for (let i = 0; i < LED_SEGMENTS; i++) {
    const lz = 12 - i * 4.8;
    _m.makeTranslation(-4.18, 0.72, lz);
    ledStrips.setMatrixAt(i * 2, _m);
    _m.makeTranslation(4.18, 0.72, lz);
    ledStrips.setMatrixAt(i * 2 + 1, _m);
    ledStrips.setColorAt(i * 2, _ledColor.setHex(0x28c8ff));
    ledStrips.setColorAt(i * 2 + 1, _ledColor.setHex(0x28c8ff));
  }
  ledStrips.instanceMatrix.needsUpdate = true;
  if (ledStrips.instanceColor) ledStrips.instanceColor.needsUpdate = true;
  scene.add(ledStrips);

  // ---- FLANKING TWILIGHT METROPOLITAN SKYLINE TOWERS (PANORAMIC 32:9 DEPTH) ----
  const rng = mulberry32(9182);
  const bldgCount = 56;
  const bldgGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const bldgMat = track(new THREE.MeshStandardMaterial({
    color: 0x263248,
    map: facadeTex,
    emissiveMap: facadeTex,
    emissive: 0xffe4c2,
    emissiveIntensity: 0.85,
    roughness: 0.55,
    metalness: 0.42,
  }));
  const buildings = new THREE.InstancedMesh(bldgGeo, bldgMat, bldgCount);
  const _q = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  for (let i = 0; i < bldgCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tier = i < 32 ? 0 : 1;
    const x = side * (13.5 + tier * 18.0 + rng() * 14.0);
    const z = 14 - (i * 3.1) - rng() * 8.0;
    const bw = 5.5 + rng() * 8.5;
    const bd = 6.0 + rng() * 9.5;
    const bh = 22.0 + rng() * 48.0;
    _pos.set(x, bh * 0.5 - 16.0, z);
    _scl.set(bw, bh, bd);
    _m.compose(_pos, _q, _scl);
    buildings.setMatrixAt(i, _m);
  }
  buildings.instanceMatrix.needsUpdate = true;
  scene.add(buildings);

  // ---- ARTICULATED 5-CAR AERODYNAMIC MONORAIL EXPRESS TRAIN ----
  const trainGroup = new THREE.Group();
  trainGroup.position.set(-2.3, 0.22, -16.0);
  scene.add(trainGroup);

  const trainBodyMat = track(new THREE.MeshStandardMaterial({
    color: 0xd8e0ec,
    roughness: 0.22,
    metalness: 0.78,
    envMapIntensity: 1.45,
  }));
  const trainStripeMat = track(new THREE.MeshStandardMaterial({
    color: 0x1680d8,
    emissive: 0x0b52a8,
    emissiveIntensity: 0.65,
    roughness: 0.24,
    metalness: 0.55,
  }));
  const cabinWinMat = track(new THREE.MeshStandardMaterial({
    color: 0xfff0d0,
    emissive: 0xffc878,
    emissiveIntensity: 1.75,
    roughness: 0.12,
    metalness: 0.1,
  }));
  const headlampMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdcf4ff,
    emissiveIntensity: 3.8,
    roughness: 0.1,
  }));
  const tailLampMat = track(new THREE.MeshStandardMaterial({
    color: 0xff2838,
    emissive: 0xff2434,
    emissiveIntensity: 3.4,
    roughness: 0.1,
  }));

  const carLen = 9.4;
  const carGap = 0.62;
  const carBodyGeo = track(new THREE.BoxGeometry(2.52, 2.25, carLen));
  const carRoofGeo = track(new THREE.BoxGeometry(2.10, 0.34, carLen * 0.94));
  const carStripeGeo = track(new THREE.BoxGeometry(2.58, 0.28, carLen * 0.99));
  const carWinBandGeo = track(new THREE.BoxGeometry(2.56, 0.76, carLen * 0.84));
  const bogieGeo = track(new THREE.BoxGeometry(1.85, 0.42, 2.4));
  const bellowsGeo = track(new THREE.BoxGeometry(2.24, 1.98, 0.68));

  for (let c = 0; c < 5; c++) {
    const cz = -c * (carLen + carGap);
    const car = new THREE.Group();
    car.position.set(0, 1.32, cz);

    const body = new THREE.Mesh(carBodyGeo, trainBodyMat);
    const roof = new THREE.Mesh(carRoofGeo, darkSteelMat);
    roof.position.y = 1.24;
    const stripe = new THREE.Mesh(carStripeGeo, trainStripeMat);
    stripe.position.y = -0.35;
    const wins = new THREE.Mesh(carWinBandGeo, cabinWinMat);
    wins.position.y = 0.32;
    const bogieF = new THREE.Mesh(bogieGeo, darkSteelMat);
    bogieF.position.set(0, -1.18, 2.8);
    const bogieR = new THREE.Mesh(bogieGeo, darkSteelMat);
    bogieR.position.set(0, -1.18, -2.8);
    car.add(body, roof, stripe, wins, bogieF, bogieR);

    // Aerodynamic nose cone on lead car (+Z faces camera for dramatic approach!)
    if (c === 0) {
      const noseGeo = track(new THREE.CylinderGeometry(0.68, 1.38, 3.2, 20));
      const nose = new THREE.Mesh(noseGeo, trainBodyMat);
      nose.rotation.x = Math.PI * 0.5;
      nose.scale.set(1.0, 1.0, 0.82);
      nose.position.set(0, -0.18, carLen * 0.5 + 1.45);
      car.add(nose);

      // Windshield visor
      const visorGeo = track(new THREE.BoxGeometry(1.92, 0.72, 1.35));
      const visor = new THREE.Mesh(visorGeo, darkSteelMat);
      visor.position.set(0, 0.36, carLen * 0.5 + 0.72);
      visor.rotation.x = 0.34;
      car.add(visor);

      // Twin HDR headlamps
      const hlGeo = track(new THREE.SphereGeometry(0.16, 12, 12));
      const hlL = new THREE.Mesh(hlGeo, headlampMat);
      hlL.position.set(-0.68, -0.45, carLen * 0.5 + 2.75);
      const hlR = new THREE.Mesh(hlGeo, headlampMat);
      hlR.position.set(0.68, -0.45, carLen * 0.5 + 2.75);
      car.add(hlL, hlR);

      // Volumetric headlamp light cones sweeping along rails
      const coneGeo = track(new THREE.ConeGeometry(1.9, 14.0, 24, 1, true));
      const coneMat = track(new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uIntensity: { value: 0.42 } },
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
        fragmentShader: `
          precision highp float;
          uniform float uIntensity;
          varying vec2 vUv;
          varying vec3 vNorm;
          varying vec3 vView;
          void main() {
            float axial = smoothstep(0.0, 0.12, 1.0 - vUv.y) * pow(vUv.y, 1.45);
            float edge = pow(abs(dot(normalize(vNorm), normalize(vView))), 1.4);
            vec3 col = vec3(0.76, 0.92, 1.0) * axial * edge * uIntensity;
            gl_FragColor = vec4(col, axial * edge * uIntensity);
          }
        `,
      }));
      const coneL = new THREE.Mesh(coneGeo, coneMat);
      coneL.rotation.x = -Math.PI * 0.5;
      coneL.position.set(-0.68, -0.52, carLen * 0.5 + 9.7);
      const coneR = new THREE.Mesh(coneGeo, coneMat);
      coneR.rotation.x = -Math.PI * 0.5;
      coneR.position.set(0.68, -0.52, carLen * 0.5 + 9.7);
      car.add(coneL, coneR);
    }

    // Articulated bellows between cars
    if (c < 4) {
      const bel = new THREE.Mesh(bellowsGeo, darkSteelMat);
      bel.position.set(0, -0.02, -(carLen * 0.5 + carGap * 0.5));
      car.add(bel);
    }

    // Ruby tail lights on rear car
    if (c === 4) {
      const tlGeo = track(new THREE.BoxGeometry(0.42, 0.14, 0.12));
      const tlL = new THREE.Mesh(tlGeo, tailLampMat);
      tlL.position.set(-0.78, -0.25, -carLen * 0.5 - 0.08);
      const tlR = new THREE.Mesh(tlGeo, tailLampMat);
      tlR.position.set(0.78, -0.25, -carLen * 0.5 - 0.08);
      car.add(tlL, tlR);
    }

    trainGroup.add(car);
  }

  // Outbound passing streamlined express train on the right track (aerodynamic tail-cap, wrap-around glass & ruby LED lightbar)
  const trainOutGroup = new THREE.Group();
  trainOutGroup.position.set(2.3, 0.22, -48.0);
  scene.add(trainOutGroup);
  const outTailNoseGeo = track(new THREE.CylinderGeometry(0.68, 1.38, 3.0, 20));
  const outVisorGeo = track(new THREE.BoxGeometry(1.94, 0.74, 1.32));
  const outTailBarGeo = track(new THREE.BoxGeometry(1.88, 0.11, 0.12));
  for (let c = 0; c < 4; c++) {
    const cz = -c * (carLen + carGap);
    const car = new THREE.Group();
    car.position.set(0, 1.32, cz);
    const body = new THREE.Mesh(carBodyGeo, trainBodyMat);
    const roof = new THREE.Mesh(carRoofGeo, darkSteelMat);
    roof.position.y = 1.24;
    const stripe = new THREE.Mesh(carStripeGeo, trainStripeMat);
    stripe.position.y = -0.35;
    const wins = new THREE.Mesh(carWinBandGeo, cabinWinMat);
    wins.position.y = 0.32;
    const bogieF = new THREE.Mesh(bogieGeo, darkSteelMat);
    bogieF.position.set(0, -1.18, 2.8);
    car.add(body, roof, stripe, wins, bogieF);
    if (c === 0) {
      const tailCap = new THREE.Mesh(outTailNoseGeo, trainBodyMat);
      tailCap.rotation.x = Math.PI * 0.5;
      tailCap.scale.set(1.0, 1.0, 0.82);
      tailCap.position.set(0, -0.18, carLen * 0.5 + 1.35);
      const rearGlass = new THREE.Mesh(outVisorGeo, darkSteelMat);
      rearGlass.position.set(0, 0.36, carLen * 0.5 + 0.68);
      rearGlass.rotation.x = 0.34;
      const tailBar = new THREE.Mesh(outTailBarGeo, tailLampMat);
      tailBar.position.set(0, -0.34, carLen * 0.5 + 2.48);
      car.add(tailCap, rearGlass, tailBar);
    } else {
      const bel = new THREE.Mesh(bellowsGeo, darkSteelMat);
      bel.position.set(0, -0.02, carLen * 0.5 + carGap * 0.5);
      car.add(bel);
    }
    trainOutGroup.add(car);
  }

  // Lighting
  const moonKey = new THREE.DirectionalLight(0xa4c8ff, 1.85);
  moonKey.position.set(16, 28, 20);
  scene.add(moonKey);

  const cityBounce = new THREE.HemisphereLight(0x5278ba, 0x1e182a, 0.86);
  scene.add(cityBounce);

  const trainHeadLight = new THREE.PointLight(0xd4f0ff, 5.5, 24, 1.6);
  trainGroup.add(trainHeadLight);
  trainHeadLight.position.set(0, 1.4, 9.2);

  const _lookTarget = new THREE.Vector3();

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 44,
    initialTime: 2.8,
    exposure: 1.06,
    chromatic: 0.0008,
    vignette: 0.26,
    grain: 0.012,
    anamorphic: 0.16,
    anamorphicTint: 0x8cd8ff,
    bloom: { threshold: 1.35, strength: 0.36, radius: 0.34 },
    cameraConfig: {
      baseDist: 17.5,
      heroHalfWidth: 7.5,
      margin: 1.12,
      minFactor: 0.92,
      maxFactor: 1.38,
    },
    update({ ballistics: b, camera, yaw, pitch, stageRig, audioData }) {
      skyMat.uniforms.uEnergy.value = b.energy;

      // Smooth inertial glide of both articulated trains along the elevated corridor
      const inboundCycle = ((b.slowTime * 11.5 + 48.0) % 148.0) - 96.0;
      trainGroup.position.z = inboundCycle;
      trainGroup.position.x = -2.3 + Math.sin(b.time * 2.2) * 0.018;

      const outboundCycle = -(((b.slowTime * 14.0 + 26.0) % 156.0) - 18.0);
      trainOutGroup.position.z = outboundCycle;

      // Diegetic viaduct safety LED strips react organically across spectral bands
      const spec = audioData?.specSmooth;
      const specLen = spec ? spec.length : 0;
      for (let i = 0; i < LED_SEGMENTS; i++) {
        const u = i / (LED_SEGMENTS - 1);
        const bin = specLen > 8 ? (spec[Math.floor(Math.pow(u, 1.4) * (specLen * 0.55))] || 0) : (b.bass * (1 - u) + b.high * u);
        const wave = 0.55 + 0.45 * Math.sin(b.time * 2.4 - i * 0.42);
        const v = Math.min(1.0, 0.25 + bin * 0.85 + wave * 0.22);
        _ledColor.setHSL(0.54 - v * 0.12 + (stageRig === 2 ? 0.32 : 0.0), 0.92, 0.35 + v * 0.42);
        ledStrips.setColorAt(i * 2, _ledColor);
        ledStrips.setColorAt(i * 2 + 1, _ledColor);
      }
      if (ledStrips.instanceColor) ledStrips.instanceColor.needsUpdate = true;

      gantryLampMat.emissiveIntensity = (2.0 + b.mid * 0.75) * (stageRig === 3 ? 0.65 : 1.0);
      cabinWinMat.emissiveIntensity = 1.55 + b.energy * 0.55;
      trainHeadLight.intensity = 4.6 + b.incandescence * 2.2;

      // Clean elevated architectural corridor viewpoint (zero smearing, strong linear perspective!)
      const camX = 3.25 + Math.sin(b.slowTime * 0.16) * 0.65 + yaw * 3.4;
      const camY = 3.65 + Math.cos(b.slowTime * 0.14) * 0.32 + pitch * 1.8;
      const camZ = 14.6;
      camera.position.set(camX, camY, camZ);
      _lookTarget.set(-0.65 + yaw * 2.2, 2.05 + pitch * 1.2, -32.0);
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 3: PANORAMIC ORBITAL OBSERVATORY DECK (UNOBSTRUCTED 3D PBR HERO EARTH)
// ============================================================================
export function buildOrbitalObservatoryScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x010206);
  scene.fog = null;
  scene.environment = library.envRT.texture;

  // Deep crisp twinkling HDR starfield (fixes stars.mesh vs undefined points!)
  const stars = track(createDeepStarfield({
    count: options.isSoftwareGl ? 2400 : 5200,
    radius: 220,
    galaxyTilt: 0.38,
  }));
  scene.add(stars.mesh);

  // ---- UNOBSTRUCTED HIGH-RES 3D PBR HERO EARTH + CURVED LIMB + TERMINATOR CITY LIGHTS ----
  // Framed so the upper 34% reveals starry space, electric-blue Rayleigh limb & polar aurora,
  // while the curved day/night terminator bisects Earth with golden city lights on the right limb!
  const earthGroup = new THREE.Group();
  earthGroup.position.set(-1.35, -7.85, -26.2);
  earthGroup.rotation.z = 0.18;
  scene.add(earthGroup);

  const EARTH_RADIUS = 13.4;
  const sunDirVec = new THREE.Vector3(-0.78, 0.28, 0.56).normalize();
  const earthGeo = track(new THREE.SphereGeometry(EARTH_RADIUS, 96, 64));
  const earthMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDirVec.clone() },
      uCityPulse: { value: 0.55 },
      uAurora: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vObjPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vObjPos = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uCityPulse;
      uniform float uAurora;
      varying vec3 vObjPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;

      float hash31(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      float fbm3(vec3 p) {
        float v = 0.0, a = 0.52;
        for (int i = 0; i < 6; i++) {
          v += a * noise3(p);
          p = p * 2.07 + vec3(1.7, 3.1, -2.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 N = normalize(vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // High-frequency crisp fractal coastlines & mountain ranges (zero blurry blobs!)
        vec3 sp = vObjPos * 3.15;
        float warp = fbm3(sp * 0.92 + vec3(2.4, -1.2, 0.8)) * 0.68;
        float elev = fbm3(sp + vec3(warp, -warp * 0.55, warp * 0.45));
        float fineCoast = (noise3(sp * 9.5) - 0.5) * 0.055 + (noise3(sp * 22.0) - 0.5) * 0.025;
        float e = elev + fineCoast;
        float mtn = fbm3(sp * 5.2 + vec3(4.1, 1.9, -3.2));
        float lat = abs(vObjPos.y);

        float landMask = smoothstep(0.488, 0.506, e);
        float coastMask = smoothstep(0.42, 0.495, e) * (1.0 - landMask);

        // Deep pelagic sapphire ocean + turquoise continental shelves
        vec3 deepOcean = vec3(0.010, 0.044, 0.135);
        vec3 shelfOcean = vec3(0.022, 0.195, 0.340);
        vec3 oceanCol = mix(deepOcean, shelfOcean, coastMask);

        // Crisp Earth continental biomes: temperate forest, Sahara ochre, rocky alpine, polar snow
        vec3 forest = vec3(0.068, 0.185, 0.092);
        vec3 steppe = vec3(0.24, 0.25, 0.14);
        vec3 desert = vec3(0.49, 0.37, 0.22);
        vec3 alpine = vec3(0.38, 0.36, 0.34);
        vec3 snow = vec3(0.90, 0.93, 0.98);

        float arid = smoothstep(0.10, 0.48, 1.0 - abs(lat - 0.30) * 3.0) * smoothstep(0.38, 0.68, fbm3(sp * 1.6 + 5.2));
        vec3 landCol = mix(forest, steppe, smoothstep(0.51, 0.60, e));
        landCol = mix(landCol, desert, arid * 0.82);
        landCol = mix(landCol, alpine, smoothstep(0.62, 0.80, e + mtn * 0.28));
        landCol = mix(landCol, snow, smoothstep(0.76, 0.88, e + mtn * 0.34));
        float polarIce = smoothstep(0.76, 0.87, lat + (e - 0.5) * 0.18);
        landCol = mix(landCol, snow, polarIce);

        vec3 albedo = mix(oceanCol, landCol, landMask);

        // Crisp topographic normal relief on land ridges
        vec3 grad = vec3(
          fbm3(sp * 3.4 + vec3(0.03, 0.0, 0.0)) - fbm3(sp * 3.4 - vec3(0.03, 0.0, 0.0)),
          fbm3(sp * 3.4 + vec3(0.0, 0.03, 0.0)) - fbm3(sp * 3.4 - vec3(0.0, 0.03, 0.0)),
          fbm3(sp * 3.4 + vec3(0.0, 0.0, 0.03)) - fbm3(sp * 3.4 - vec3(0.0, 0.0, 0.03))
        );
        vec3 bumpN = normalize(N - grad * (landMask * 0.65));

        // Physically calibrated day/night terminator + warm orange-crimson Rayleigh sunset band
        float ndl = dot(bumpN, L);
        float dayDiff = smoothstep(-0.08, 0.16, ndl) * max(0.0, ndl);
        float twilight = exp(-pow((ndl + 0.01) * 9.5, 2.0));

        // Crisp solar glint on specular ocean water
        vec3 H = normalize(L + V);
        float oceanSpec = pow(max(dot(N, H), 0.0), 56.0) * (1.0 - landMask) * smoothstep(0.0, 0.18, ndl);

        // Cloud drop-shadow cast from the elevated cloud shell
        vec3 cloudPos = (vObjPos + L * 0.025) * 3.8 + vec3(uTime * 0.008, 0.0, 0.0);
        float cShadow = smoothstep(0.51, 0.75, fbm3(cloudPos)) * 0.42;

        vec3 dayColor = albedo * (dayDiff * 1.62 * (1.0 - cShadow) + 0.012)
                      + vec3(1.15, 0.42, 0.14) * twilight * 0.34
                      + vec3(1.05, 0.98, 0.88) * oceanSpec * 0.95;

        // Luminous HDR golden metropolitan city-light clusters & highway webs on night-side continents!
        float nightMask = smoothstep(0.05, -0.14, ndl) * landMask * (1.0 - polarIce);
        float metroRegion = smoothstep(0.46, 0.68, fbm3(vObjPos * 11.5 + vec3(1.2, -2.1, 3.3)));
        float sparks = pow(noise3(vObjPos * 58.0), 2.4) * 0.8 + pow(noise3(vObjPos * 118.0), 3.0) * 1.4;
        float coastalBias = smoothstep(0.72, 0.49, e);
        float cities = metroRegion * sparks * (0.45 + 0.75 * coastalBias) * nightMask;
        vec3 nightLights = vec3(2.45, 1.55, 0.56) * cities * (1.35 + uCityPulse * 0.85);

        // Intense thin Rayleigh atmospheric blue scatter along the curved orbital horizon
        float ndv = max(dot(N, V), 0.0);
        float fres = pow(1.0 - ndv, 3.2);
        vec3 atmoRim = mix(vec3(0.18, 0.56, 1.0), vec3(0.45, 0.86, 1.0), fres)
                     * fres * (0.38 + smoothstep(-0.26, 0.35, ndl) * 1.35);

        // Undulating emerald-cyan-violet orbital aurora oval along the high-latitude horizon
        float aurBand = exp(-pow((lat - 0.58) * 13.0, 2.0));
        float aurCurtain = smoothstep(0.42, 0.82, fbm3(vObjPos * 8.5 + vec3(uTime * 0.08, 0.0, -uTime * 0.05)));
        vec3 auroraCol = mix(vec3(0.12, 1.35, 0.72), vec3(0.42, 0.58, 1.45), smoothstep(0.54, 0.66, lat))
                       * aurBand * aurCurtain * (0.45 + uAurora * 1.15) * (0.45 + nightMask * 1.25);

        vec3 col = dayColor + nightLights + atmoRim + auroraCol;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  earthGroup.add(earthMesh);

  // Separate Elevated Rotating 3D Cloud Shell (radius EARTH_RADIUS + 0.22)
  const cloudGeo = track(new THREE.SphereGeometry(EARTH_RADIUS + 0.22, 72, 48));
  const cloudMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDirVec.clone() },
    },
    vertexShader: `
      varying vec3 vObjPos;
      varying vec3 vWorldNorm;
      void main() {
        vObjPos = normalize(position);
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vObjPos;
      varying vec3 vWorldNorm;

      float hash31(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      float fbm3(vec3 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise3(p);
          p = p * 2.12 + vec3(2.1, -1.7, 1.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 p = vObjPos * 3.8 + vec3(uTime * 0.008, 0.0, 0.0);
        float w = fbm3(p * 1.25) * 0.72;
        float c = fbm3(p + vec3(w, -w * 0.45, w * 0.35));
        float alpha = smoothstep(0.51, 0.76, c) * 0.80;
        if (alpha < 0.01) discard;
        float ndl = dot(normalize(vWorldNorm), normalize(uSunDir));
        float lit = smoothstep(-0.14, 0.24, ndl);
        float sunset = exp(-pow((ndl + 0.02) * 8.0, 2.0));
        vec3 col = mix(vec3(0.03, 0.05, 0.10), vec3(0.98, 0.99, 1.0), lit)
                 + vec3(0.95, 0.42, 0.18) * sunset * 0.35;
        gl_FragColor = vec4(col, alpha * (0.20 + 0.80 * lit));
      }
    `,
  }));
  const cloudShell = new THREE.Mesh(cloudGeo, cloudMat);
  earthGroup.add(cloudShell);

  // Crisp Electric-Blue Rayleigh Atmospheric Limb Halo Shell (HDR bloom-ready!)
  const atmoGeo = track(new THREE.SphereGeometry(EARTH_RADIUS + 0.82, 64, 48));
  const atmoMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: sunDirVec.clone() },
      uPulse: { value: 0.3 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uSunDir;
      uniform float uPulse;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vec3 N = normalize(vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float limb = pow(clamp(0.62 + dot(N, V), 0.0, 1.0), 4.6);
        float sunMask = smoothstep(-0.28, 0.45, dot(-N, normalize(uSunDir)));
        vec3 col = mix(vec3(0.16, 0.56, 1.35), vec3(0.55, 0.92, 1.65), limb)
                 * limb * (0.35 + sunMask * 1.45) * (1.0 + uPulse * 0.18);
        gl_FragColor = vec4(col, clamp(limb * 0.96, 0.0, 1.0));
      }
    `,
  }));
  earthGroup.add(new THREE.Mesh(atmoGeo, atmoMat));

  // ---- CLEAN DARK-TITANIUM PANORAMIC CUPOLA MULLIONS & LOWER SILL (ZERO CLUTTER!) ----
  const cupolaGroup = new THREE.Group();
  scene.add(cupolaGroup);

  const titaniumMat = track(new THREE.MeshStandardMaterial({
    color: 0x202734,
    roughness: 0.30,
    metalness: 0.86,
    envMapIntensity: 1.25,
  }));
  const trimMat = track(new THREE.MeshStandardMaterial({
    color: 0x323c4e,
    roughness: 0.24,
    metalness: 0.90,
    envMapIntensity: 1.35,
  }));

  const sillGeo = track(new THREE.CylinderGeometry(7.2, 7.6, 0.72, 48, 1, true, Math.PI * 0.62, Math.PI * 0.76));
  const sill = new THREE.Mesh(sillGeo, titaniumMat);
  sill.material.side = THREE.DoubleSide;
  sill.position.set(0, -2.55, 0.0);
  cupolaGroup.add(sill);

  const upperRingGeo = track(new THREE.TorusGeometry(6.9, 0.16, 14, 48, Math.PI * 0.85));
  const upperRing = new THREE.Mesh(upperRingGeo, titaniumMat);
  upperRing.rotation.x = Math.PI * 0.5;
  upperRing.rotation.z = Math.PI * 0.575;
  upperRing.position.set(0, 2.75, 0.0);
  cupolaGroup.add(upperRing);

  const mullionGeo = track(new THREE.BoxGeometry(0.15, 5.9, 0.24));
  const mullionAngles = [-0.88, -0.44, 0.44, 0.88];
  const mullions = new THREE.InstancedMesh(mullionGeo, trimMat, mullionAngles.length);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _euler = new THREE.Euler();
  mullionAngles.forEach((ang, idx) => {
    const r = 6.85;
    _p.set(Math.sin(ang) * r, 0.05, -Math.cos(ang) * r);
    _euler.set(0.08, -ang, 0);
    _q.setFromEuler(_euler);
    _m.compose(_p, _q, _s);
    mullions.setMatrixAt(idx, _m);
  });
  mullions.instanceMatrix.needsUpdate = true;
  cupolaGroup.add(mullions);

  const ledStripGeo = track(new THREE.BoxGeometry(0.40, 0.042, 0.06));
  const sillLedMat = track(new THREE.MeshStandardMaterial({
    color: 0x70e0ff,
    emissive: 0x34ccff,
    emissiveIntensity: 1.85,
    roughness: 0.2,
  }));
  const sillLeds = new THREE.InstancedMesh(ledStripGeo, sillLedMat, 6);
  for (let i = 0; i < 6; i++) {
    const ang = -0.58 + (i / 5) * 1.16;
    _p.set(Math.sin(ang) * 6.95, -2.16, -Math.cos(ang) * 6.95);
    _euler.set(0, -ang, 0);
    _q.setFromEuler(_euler);
    _m.compose(_p, _q, _s);
    sillLeds.setMatrixAt(i, _m);
  }
  sillLeds.instanceMatrix.needsUpdate = true;
  cupolaGroup.add(sillLeds);

  const earthBounce = new THREE.DirectionalLight(0x6ab4ff, 1.85);
  earthBounce.position.set(-4, -5, -12);
  scene.add(earthBounce);
  const cabinRim = new THREE.PointLight(0x98c4f4, 1.35, 16, 1.7);
  cabinRim.position.set(0, 2.6, 2.2);
  scene.add(cabinRim);

  const _lookTarget = new THREE.Vector3();

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 42,
    initialTime: 2.5,
    exposure: 1.06,
    chromatic: 0.0006,
    vignette: 0.22,
    grain: 0.010,
    anamorphic: 0.12,
    anamorphicTint: 0x70c4ff,
    bloom: { threshold: 1.18, strength: 0.38, radius: 0.36 },
    cameraConfig: {
      baseDist: 6.2,
      heroHalfWidth: 4.5,
      margin: 1.08,
      minFactor: 0.94,
      maxFactor: 1.18,
    },
    update({ ballistics: b, camera, yaw, pitch, pixelRatio, stageRig }) {
      earthMesh.rotation.y = 1.45 + b.slowTime * 0.022;
      cloudShell.rotation.y = 1.45 + b.slowTime * 0.028;

      earthMat.uniforms.uTime.value = b.slowTime;
      earthMat.uniforms.uCityPulse.value = 0.45 + b.mid * 0.85 + b.energy * 0.55;
      earthMat.uniforms.uAurora.value = 0.35 + b.incandescence * 0.95 + b.high * 0.65;
      cloudMat.uniforms.uTime.value = b.slowTime;
      atmoMat.uniforms.uPulse.value = b.incandescence;

      sillLedMat.emissiveIntensity = (1.55 + b.energy * 0.95) * (stageRig === 3 ? 0.55 : 1.0);
      stars.update(b.time, pixelRatio || 1.0);

      const camYaw = Math.max(-0.36, Math.min(0.36, Math.sin(b.slowTime * 0.09) * 0.04 + yaw * 0.32));
      const camPitch = Math.max(-0.22, Math.min(0.24, Math.cos(b.slowTime * 0.08) * 0.02 + pitch * 0.24));
      camera.position.set(
        Math.sin(camYaw) * 1.4,
        0.25 + Math.sin(camPitch) * 0.8,
        0.25
      );
      _lookTarget.set(
        Math.sin(camYaw) * 12.0,
        0.35 + Math.sin(camPitch) * 7.5,
        -24.0
      );
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 4: CRYSTALLINE SUBGLACIAL ICE CAVERN (ANCHORED STALACTITES + 32 COLUMNS)
// ============================================================================
export function buildSubglacialCavernScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x030b18);
  scene.fog = new THREE.FogExp2(0x041226, 0.0155);
  scene.environment = library.envRT.texture;

  const FLOOR_Y = -2.25;

  // ---- VAULTED 3D GLACIAL ICE CAVERN SHELL (DRIVEN BY computeSubglacialCeilingHeight) ----
  const vaultGeo = track(new THREE.PlaneGeometry(34, 62, 68, 56));
  vaultGeo.rotateX(Math.PI * 0.5);
  const vPos = vaultGeo.attributes.position;
  for (let i = 0; i < vPos.count; i++) {
    const x = vPos.getX(i);
    const z = vPos.getZ(i) - 14.0;
    const cy = computeSubglacialCeilingHeight(x, z);
    // Curve outer cavern edges cleanly down below the meltwater floor to enclose the glacier vault
    const edgeDrop = Math.pow(Math.min(1.0, Math.abs(x) / 16.5), 4.2) * 8.4;
    vPos.setXYZ(i, x, cy - edgeDrop, z);
  }
  vaultGeo.computeVertexNormals();

  // Deep sapphire Fresnel subsurface-scattering glacial ice shader with 3D fracture veining (ZERO repetitive sine stripes!)
  const iceVaultMat = track(new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uLightCol: { value: new THREE.Color(0x38dcff) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform vec3 uLightCol;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;

      float hash31(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      float ridged(vec3 p) {
        float v = 0.0, a = 0.55;
        for (int i = 0; i < 4; i++) {
          v += a * (1.0 - abs(noise3(p) * 2.0 - 1.0));
          p = p * 2.15 + vec3(1.7, -2.3, 1.1);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 p = vWorldPos * 0.28;
        float iceFacets = ridged(p * 1.45);
        float fineCracks = smoothstep(0.76, 0.94, ridged(p * 3.8 + 4.2));
        vec3 bumpN = normalize(N + vec3(
          noise3(p * 4.5 + vec3(0.2,0,0)) - noise3(p * 4.5 - vec3(0.2,0,0)),
          noise3(p * 4.5 + vec3(0,0.2,0)) - noise3(p * 4.5 - vec3(0,0.2,0)),
          noise3(p * 4.5 + vec3(0,0,0.2)) - noise3(p * 4.5 - vec3(0,0,0.2))
        ) * 0.72);

        float ndv = abs(dot(bumpN, V));
        float fres = pow(1.0 - ndv, 2.8);

        vec3 deepCobalt = vec3(0.010, 0.036, 0.095);
        vec3 midGlacier = vec3(0.028, 0.145, 0.305);
        vec3 sssCyan = vec3(0.11, 0.52, 0.82);
        vec3 col = mix(deepCobalt, midGlacier, iceFacets * 0.72);
        col = mix(col, sssCyan, fres * 0.62 + fineCracks * 0.36);

        // Overhead sunlight refracting softly through glacial ice ceiling
        float zenithSss = smoothstep(4.2, 10.6, vWorldPos.y) * (0.42 + 0.58 * iceFacets);
        col += vec3(0.16, 0.64, 0.98) * zenithSss * (0.36 + uEnergy * 0.24);

        // Specular crystal bounce from the 32 illuminated spectrum columns below
        vec3 L = normalize(vec3(0.0, -2.5, -14.0) - vWorldPos);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(bumpN, H), 0.0), 34.0);
        col += uLightCol * spec * (0.55 + uEnergy * 0.65);

        // Deep glacial mist fog blending cleanly into the backlit sanctuary end-wall
        float d = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(d * 0.017, 2.0));
        col = mix(col, vec3(0.018, 0.068, 0.145), clamp(fogF, 0.0, 0.88));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  scene.add(new THREE.Mesh(vaultGeo, iceVaultMat));

  // Backlit Subglacial Sanctuary End-Wall & Volumetric Ice Crevasse Glow (ELIMINATES flat black oval void!)
  const backWallGeo = track(new THREE.PlaneGeometry(38, 22, 32, 20));
  const bwPos = backWallGeo.attributes.position;
  for (let i = 0; i < bwPos.count; i++) {
    const x = bwPos.getX(i);
    const y = bwPos.getY(i);
    const curveZ = -35.5 + (x * x) * 0.018 + Math.sin(x * 0.35 + y * 0.42) * 0.65;
    bwPos.setXYZ(i, x, y + 3.2, curveZ);
  }
  backWallGeo.computeVertexNormals();
  const backWallMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uEnergy: { value: 0.4 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = vUv - vec2(0.5, 0.42);
        // Translucent sunlit ice crevasse shaft filtering down into the far cavern depths
        float crevasse = exp(-pow(p.x * 4.8 + sin(vUv.y * 6.0) * 0.18, 2.0)) * smoothstep(0.05, 0.85, vUv.y);
        float radialGlow = exp(-dot(p * vec2(1.6, 2.2), p * vec2(1.6, 2.2)) * 2.4);
        vec3 baseIce = vec3(0.018, 0.072, 0.165);
        vec3 shaft = vec3(0.22, 0.78, 1.25) * (crevasse * 0.65 + radialGlow * 0.42) * (0.85 + uEnergy * 0.45);
        gl_FragColor = vec4(baseIce + shaft, 1.0);
      }
    `,
  }));
  scene.add(new THREE.Mesh(backWallGeo, backWallMat));

  // ---- 54 FACETED 3D GLACIAL STALACTITES STRICTLY ANCHORED INTO CEILING ----
  const stalGeo = track(new THREE.ConeGeometry(0.46, 1.0, 6, 3).toNonIndexed());
  stalGeo.rotateX(Math.PI);
  stalGeo.translate(0, -0.5, 0);
  stalGeo.computeVertexNormals();

  const stalMat = track(new THREE.MeshStandardMaterial({
    color: 0x72d4ff,
    emissive: 0x0f4d82,
    emissiveIntensity: 0.68,
    roughness: 0.12,
    metalness: 0.16,
    flatShading: true,
    envMapIntensity: 1.75,
  }));

  const STAL_COUNT = 54;
  const stalactites = new THREE.InstancedMesh(stalGeo, stalMat, STAL_COUNT);
  const rng = mulberry32(7331);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  const _euler = new THREE.Euler();

  for (let i = 0; i < STAL_COUNT; i++) {
    const x = (rng() - 0.5) * 23.0;
    const z = 4.0 - rng() * 36.0;
    const ceilY = computeSubglacialCeilingHeight(x, z);
    const len = 1.65 + rng() * 2.85;
    const rad = 0.52 + rng() * 0.65;
    // Root embedded +0.42 ABOVE ceilingY so ZERO stalactites ever detach or float!
    _pos.set(x, ceilY + 0.42, z);
    _euler.set((rng() - 0.5) * 0.05, rng() * Math.PI * 2, (rng() - 0.5) * 0.05);
    _q.setFromEuler(_euler);
    _scl.set(rad, len, rad);
    _m.compose(_pos, _q, _scl);
    stalactites.setMatrixAt(i, _m);
  }
  stalactites.instanceMatrix.needsUpdate = true;
  scene.add(stalactites);

  // ---- REFLECTIVE GLACIAL MELTWATER FLOOR (PlanarReflectionPass) ----
  const planarRefl = track(createPlanarReflection({
    yLevel: FLOOR_Y,
    hdrFloatSupported: options.hdrFloatSupported ?? true,
  }));
  const { material: waterMat, uniforms: waterUniforms } = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt?.normalMap,
    roughnessMap: library.basalt?.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.45,
    reflectStrength: 1.22,
    roughnessScale: 0.48,
    distortion: 0.12,
    baseColor: 0x041224,
    fogColor: 0x041226,
    fogDensity: 0.015,
    accentLightPos: [0, 4, -14],
    accentLightColor: 0x38d8ff,
    secondLightColor: 0x6280ff,
  });
  track(waterMat);
  const floorGeo = track(new THREE.PlaneGeometry(46, 72));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, waterMat);
  floorMesh.position.set(0, FLOOR_Y, -16);
  scene.add(floorMesh);

  // ---- 32 FACETED QUARTZ CRYSTAL OBELISK SPECTRUM COLUMNS (SHARP PYRAMIDAL TIPS + HDR CORE BLOOM!) ----
  const COL_COUNT = 32;
  // Build custom sharp-faceted hexagonal quartz obelisk: shaft [0..0.82] + faceted pyramid tip [0.82..1.0]
  const crystalPts = [
    new THREE.Vector2(0.48, 0.0),
    new THREE.Vector2(0.38, 0.80),
    new THREE.Vector2(0.012, 1.0),
  ];
  const colGeo = track(new THREE.LatheGeometry(crystalPts, 6).toNonIndexed());
  colGeo.computeVertexNormals();

  const colMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uEnergy: { value: 0.5 },
      uIncandescence: { value: 0.5 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying vec3 vInstCol;
      varying float vLocalY;
      void main() {
        vLocalY = clamp(position.y, 0.0, 1.0);
        #ifdef USE_INSTANCING_COLOR
          vInstCol = instanceColor;
        #else
          vInstCol = vec3(0.25, 0.85, 1.0);
        #endif
        vec4 lp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
          mat3 instN = mat3(instanceMatrix);
          vWorldNorm = normalize(mat3(modelMatrix) * (instN * normal));
        #else
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
        #endif
        vec4 wp = modelMatrix * lp;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uIncandescence;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying vec3 vInstCol;
      varying float vLocalY;
      void main() {
        vec3 N = normalize(vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L1 = normalize(vec3(-0.45, 0.82, 0.55));
        vec3 L2 = normalize(vec3(0.65, 0.35, -0.45));

        float ndl1 = max(dot(N, L1), 0.0);
        float ndl2 = max(dot(N, L2), 0.0);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
        float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0);
        float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 28.0);

        // Deep sapphire crystal base rising to luminous refractive quartz tip (controlled HDR avoids whiteout!)
        vec3 deepBase = vec3(0.015, 0.10, 0.30);
        vec3 bodyCol = mix(deepBase, vInstCol * 0.92, smoothstep(0.06, 0.78, vLocalY));
        float tipGlow = smoothstep(0.62, 0.99, vLocalY);
        vec3 hdrCore = mix(vInstCol, vec3(0.76, 0.96, 1.0), 0.45) * tipGlow * (0.42 + uIncandescence * 0.54);

        vec3 col = bodyCol * (0.30 + ndl1 * 0.72 + ndl2 * 0.30)
                 + vInstCol * fres * (0.55 + uEnergy * 0.42)
                 + vec3(0.86, 0.97, 1.0) * (spec1 * 0.95 + spec2 * 0.45)
                 + hdrCore;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const columns = new THREE.InstancedMesh(colGeo, colMat, COL_COUNT);
  const colBaseX = new Float32Array(COL_COUNT);
  const colBaseZ = new Float32Array(COL_COUNT);
  const colSmooth = new Float32Array(COL_COUNT);
  const _colColor = new THREE.Color();

  // Two sweeping semicircular crystalline colonnades facing the camera (gorgeous on 4:3..32:9!)
  for (let i = 0; i < COL_COUNT; i++) {
    const u = i / (COL_COUNT - 1);
    const arcAng = (u - 0.5) * Math.PI * 0.88;
    const rad = 11.2 + (i % 2) * 2.4;
    colBaseX[i] = Math.sin(arcAng) * rad;
    colBaseZ[i] = -6.5 - Math.cos(arcAng) * rad * 0.72;
    colSmooth[i] = 0.28;
    _pos.set(colBaseX[i], FLOOR_Y - 0.15, colBaseZ[i]);
    _scl.set(1.0, 1.6, 1.0);
    _m.compose(_pos, _q.identity(), _scl);
    columns.setMatrixAt(i, _m);
    columns.setColorAt(i, _colColor.setHSL(0.54 + u * 0.10, 0.88, 0.58));
  }
  columns.instanceMatrix.needsUpdate = true;
  if (columns.instanceColor) columns.instanceColor.needsUpdate = true;
  scene.add(columns);

  // Subtle floating glacial ice-dust motes (excluded from planar reflection pass for 60 FPS!)
  const MOTE_COUNT = options.isSoftwareGl ? 320 : 720;
  const moteGeo = track(new THREE.BufferGeometry());
  const motePos = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    motePos[i * 3] = (rng() - 0.5) * 26;
    motePos[i * 3 + 1] = FLOOR_Y + 0.5 + rng() * 8.5;
    motePos[i * 3 + 2] = 6.0 - rng() * 34;
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = track(new THREE.PointsMaterial({
    color: 0xb6eeff,
    size: 0.085,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(motes);

  // Cavern Illumination
  const keyIceLight = new THREE.PointLight(0x46d4ff, 6.5, 42, 1.5);
  keyIceLight.position.set(0, 5.2, -12.0);
  scene.add(keyIceLight);

  const rimSapphire = new THREE.DirectionalLight(0x88d8ff, 1.6);
  rimSapphire.position.set(-8, 12, 10);
  scene.add(rimSapphire);

  const deepBounce = new THREE.HemisphereLight(0x2884c8, 0x061428, 0.65);
  scene.add(deepBounce);

  const _lookTarget = new THREE.Vector3();

  return {
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    vFovDeg: 44,
    initialTime: 2.6,
    exposure: 1.04,
    chromatic: 0.0009,
    vignette: 0.24,
    grain: 0.012,
    anamorphic: 0.14,
    anamorphicTint: 0x70e4ff,
    bloom: { threshold: 1.48, strength: 0.30, radius: 0.32 },
    cameraConfig: {
      baseDist: 16.5,
      heroHalfWidth: 10.0,
      margin: 1.12,
      minFactor: 0.90,
      maxFactor: 1.35,
    },
    preRender(rendererRef, cameraRef, ctx) {
      planarRefl.render(rendererRef, scene, cameraRef, floorMesh, {
        qualityTier: ctx?.qualityTier ?? 0,
        isSoftwareGl: Boolean(ctx?.isSoftwareGl),
      });
    },
    update({ ballistics: b, camera, yaw, pitch, dt, stageRig, audioData }) {
      const safeDt = Math.max(0.001, Math.min(0.06, dt || 1 / 60));
      iceVaultMat.uniforms.uTime.value = b.simTime;
      iceVaultMat.uniforms.uEnergy.value = b.energy;
      waterUniforms.uTime.value = b.simTime;
      waterUniforms.uAudioEnergy.value = b.energy;

      // Update 32 hexagonal crystalline spectrum columns tightly synced with audio FFT & Demo Tone
      const spec = audioData?.specSmooth;
      const freq = audioData?.freqMain;
      const len = spec ? spec.length : (freq ? freq.length : 0);
      const atk = 1 - Math.exp(-safeDt * 13.5);
      const rel = 1 - Math.exp(-safeDt * 5.0);

      for (let i = 0; i < COL_COUNT; i++) {
        // Symmetric musical spectrum mapping (bass at center or smooth log sweep across colonnade)
        const u = i / (COL_COUNT - 1);
        const symU = Math.abs(u - 0.5) * 2.0; // Low-end hero columns near center, shimmering highs on flanks
        let raw = 0;
        if (len > 8) {
          const idx = Math.min(len - 1, Math.floor(Math.pow(symU, 1.45) * (len * 0.62)));
          raw = spec ? (spec[idx] || 0) : ((freq[idx] || 0) / 255);
        } else {
          raw = b.bass * (1 - symU) + b.high * symU;
        }
        // Subtle living idle crystalline breath when silent, soaring rises on audio peaks
        const idleBreath = b.idleBlend * (0.12 + 0.08 * Math.sin(b.time * 1.4 + i * 0.45));
        const targetVal = Math.max(idleBreath, raw * 0.92 + b.energy * 0.14);
        const prev = colSmooth[i];
        colSmooth[i] = prev + (targetVal - prev) * (targetVal > prev ? atk : rel);

        const colH = 1.05 + colSmooth[i] * 5.65;
        _pos.set(colBaseX[i], FLOOR_Y - 0.12, colBaseZ[i]);
        _scl.set(0.88 + colSmooth[i] * 0.22, colH, 0.88 + colSmooth[i] * 0.22);
        _m.compose(_pos, _q.identity(), _scl);
        columns.setMatrixAt(i, _m);

        const hue = 0.52 + (1.0 - symU) * 0.07 + (stageRig === 2 ? 0.24 : 0.0);
        const lit = 0.40 + colSmooth[i] * 0.48;
        _colColor.setHSL(hue, 0.90, lit);
        columns.setColorAt(i, _colColor);
      }
      columns.instanceMatrix.needsUpdate = true;
      if (columns.instanceColor) columns.instanceColor.needsUpdate = true;

      colMat.uniforms.uEnergy.value = b.energy * (stageRig === 3 ? 0.72 : 1.0);
      colMat.uniforms.uIncandescence.value = (0.35 + b.incandescence * 1.15) * (stageRig === 3 ? 0.72 : 1.0);
      backWallMat.uniforms.uEnergy.value = b.energy;
      keyIceLight.intensity = 5.5 + b.incandescence * 3.5;

      // Gentle breathing drift along the subglacial meltwater nave
      const cx = Math.sin(b.slowTime * 0.16) * 1.45 + yaw * 3.8;
      const cy = 0.85 + Math.cos(b.slowTime * 0.14) * 0.28 + pitch * 1.9;
      const cz = 7.4;
      camera.position.set(cx, cy, cz);
      _lookTarget.set(yaw * 2.2, 0.65 + pitch * 1.4, -14.5);
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 5: HYDROTHERMAL VENTS & DEEP-SEA BIOLUMINESCENT JELLYFISH
// ============================================================================
function createSculptedChimneyGeometry(height, baseRadius, seed) {
  const rng = mulberry32(seed);
  const pts = [];
  const tiers = 16;
  for (let i = 0; i <= tiers; i++) {
    const t = i / tiers; // 0 = seabed base, 1 = vent orifice
    const taper = Math.pow(1.0 - t * 0.74, 0.85);
    // Multi-tiered organic mineral flange ledges (ZERO flat geometric cylinders!)
    const flange = Math.sin(t * Math.PI * 5.0 + seed) * 0.16 * (1.0 - t * 0.4) + (rng() - 0.5) * 0.14;
    const r = Math.max(0.16, baseRadius * (taper + flange));
    pts.push(new THREE.Vector2(r, t * height));
  }
  // Inward crater throat rim at top
  pts.push(new THREE.Vector2(baseRadius * 0.14, height * 0.96));
  const geo = new THREE.LatheGeometry(pts, 20);
  // Subtle organic rocky vertex displacement
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const bump = 1.0 + 0.12 * Math.sin(ang * 3.0 + vy * 1.6 + seed) + 0.08 * Math.cos(ang * 5.0 - vy * 2.3);
    pos.setXYZ(i, vx * bump, vy, vz * bump);
  }
  geo.computeVertexNormals();
  return geo;
}

function createJellyfishBellGeometry() {
  // Sculpted organic domed jellyfish umbrella bell via LatheGeometry
  const pts = [];
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = apex, 1 = scalloped margin lip
    const ang = t * Math.PI * 0.58;
    const r = Math.sin(ang) * (0.95 + 0.08 * Math.sin(t * Math.PI * 2.0));
    const y = Math.cos(ang) * 0.72 - 0.05;
    pts.push(new THREE.Vector2(Math.max(0.005, r), y));
  }
  // Slight inward curl at bell margin
  pts.push(new THREE.Vector2(0.84, -0.24));
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

function createJellyfishTentaclesGeometry() {
  // 8 multi-segment curved trailing tentacles merged cleanly into 1 BufferGeometry (1 draw call per jellyfish!)
  const tentacleCount = 8;
  const segsPerTent = 14;
  const positions = [];
  const uvs = [];
  const indices = [];
  let vOffset = 0;

  for (let k = 0; k < tentacleCount; k++) {
    const ang = (k / tentacleCount) * Math.PI * 2;
    const ringR = k < 4 ? 0.24 : 0.62;
    const tentLen = k < 4 ? 2.55 : 2.15;
    const width = k < 4 ? 0.055 : 0.032;
    const bx = Math.cos(ang) * ringR;
    const bz = Math.sin(ang) * ringR;
    const tx = -Math.sin(ang);
    const tz = Math.cos(ang);

    for (let s = 0; s <= segsPerTent; s++) {
      const v = s / segsPerTent;
      const taper = (1.0 - v * 0.85) * width;
      const y = -0.10 - v * tentLen;
      positions.push(bx - tx * taper, y, bz - tz * taper);
      positions.push(bx + tx * taper, y, bz + tz * taper);
      // Store tentacle index in uv.x and length fraction in uv.y for smooth GPU sway
      uvs.push(k / tentacleCount, v);
      uvs.push(k / tentacleCount, v);
    }

    for (let s = 0; s < segsPerTent; s++) {
      const i0 = vOffset + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
    vOffset += (segsPerTent + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildHydrothermalVentsScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  // Rich abyssal pelagic blue-black water volume & exponential scattering fog
  scene.background = new THREE.Color(0x020812);
  scene.fog = new THREE.FogExp2(0x030c1a, 0.022);
  scene.environment = library.envRT.texture;

  // ---- HIGH-SUBDIVISION DISPLACED VOLCANIC SEABED (getAbyssTerrainHeight) ----
  const bedGeo = track(new THREE.PlaneGeometry(58, 52, 112, 92));
  bedGeo.rotateX(-Math.PI * 0.5);
  const bPos = bedGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const z = bPos.getZ(i) - 6.0;
    bPos.setXYZ(i, x, getAbyssTerrainHeight(x, z), z);
  }
  bedGeo.computeVertexNormals();

  const seabedMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIncandescence: { value: 0.45 },
      uCoreFlash: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uIncandescence;
      uniform float uCoreFlash;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;

      float hash31(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      void main() {
        vec3 N = normalize(vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(0.25, 0.92, 0.30));

        // Craggy volcanic basalt micro-grain & rock perturbation (eliminates smooth plastic look!)
        vec3 rp = vWorldPos * 1.35;
        float grain = noise3(rp * 2.2) * 0.55 + noise3(rp * 5.8) * 0.30 + noise3(rp * 13.0) * 0.15;
        vec3 bumpN = normalize(N + vec3(
          noise3(rp * 3.4 + vec3(0.18,0,0)) - noise3(rp * 3.4 - vec3(0.18,0,0)),
          0.0,
          noise3(rp * 3.4 + vec3(0,0,0.18)) - noise3(rp * 3.4 - vec3(0,0,0.18))
        ) * 0.85);

        float diff = max(dot(bumpN, L), 0.0);
        float riftCenter = sin(vWorldPos.z * 0.085) * 2.2;
        float distRift = abs(vWorldPos.x - riftCenter);

        // Dark volcanic basalt crust + ochre sulfide mineral deposits along the rift floor
        vec3 basalt = mix(vec3(0.012, 0.020, 0.032), vec3(0.042, 0.058, 0.075), grain);
        vec3 sulfide = vec3(0.18, 0.10, 0.048) * (0.65 + grain * 0.7);
        float sulfMask = smoothstep(6.5, 1.2, distRift) * (0.5 + 0.5 * sin(vWorldPos.x * 1.4 + vWorldPos.z * 1.2));
        vec3 albedo = mix(basalt, sulfide, sulfMask * 0.68);

        // Glowing magmatic tectonic rift fissures cutting along the abyssal floor
        float crack1 = abs(vWorldPos.x - riftCenter + sin(vWorldPos.z * 0.48) * 0.85);
        float crack2 = abs(vWorldPos.x - riftCenter * 0.7 - cos(vWorldPos.z * 0.35) * 2.6);
        float magmaMask = (exp(-crack1 * 5.2) + exp(-crack2 * 5.8) * 0.65)
                        * smoothstep(-1.4, -3.5, vWorldPos.y);
        float pulse = 0.72 + 0.28 * sin(vWorldPos.z * 0.65 - uTime * 1.1);
        vec3 magmaCol = mix(vec3(1.25, 0.26, 0.04), vec3(2.65, 1.22, 0.26), magmaMask * pulse)
                      * magmaMask * (0.68 + uIncandescence * 0.95 + uCoreFlash * 0.6);

        // Subtle cool pelagic ocean grazing sheen on upper ridges
        float fres = pow(1.0 - max(dot(bumpN, V), 0.0), 3.6);
        vec3 col = albedo * (0.24 + diff * 0.88) + vec3(0.016, 0.095, 0.165) * fres * (0.45 + grain * 0.75) + magmaCol;

        float d = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(d * 0.024, 2.0));
        col = mix(col, vec3(0.010, 0.038, 0.085), clamp(fogF, 0.0, 0.94));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  scene.add(new THREE.Mesh(bedGeo, seabedMat));

  // ---- 6 ORGANIC SCULPTED MULTI-TIERED BLACK-SMOKER HYDROTHERMAL CHIMNEYS ----
  const chimneySpecs = [
    { x: -6.2, z: -6.8, height: 4.55, baseRadius: 1.55, seed: 101 },
    { x: -2.1, z: -4.2, height: 3.85, baseRadius: 1.38, seed: 202 },
    { x: 1.85, z: -6.4, height: 5.15, baseRadius: 1.72, seed: 303 },
    { x: 5.95, z: -5.0, height: 4.10, baseRadius: 1.45, seed: 404 },
    { x: -9.8, z: -10.5, height: 5.35, baseRadius: 1.82, seed: 505 },
    { x: 9.65, z: -10.2, height: 4.95, baseRadius: 1.68, seed: 606 },
  ];

  // Mineral-encrusted volcanic chimney material with warm rim lighting & rocky normal relief (zero flat black silhouettes!)
  const chimneyMat = track(new THREE.MeshStandardMaterial({
    color: 0x453d38,
    emissive: 0x160a06,
    emissiveIntensity: 0.45,
    roughness: 0.78,
    metalness: 0.16,
    envMapIntensity: 1.2,
    ...(library.basalt?.normalMap ? { normalMap: library.basalt.normalMap } : {}),
    normalScale: new THREE.Vector2(0.55, 0.55),
  }));
  const ventGlowMat = track(new THREE.MeshStandardMaterial({
    color: 0xff822c,
    emissive: 0xff4e0e,
    emissiveIntensity: 3.2,
    roughness: 0.25,
  }));
  const ventGlowGeo = track(new THREE.SphereGeometry(0.36, 12, 10));

  const chimneyMeta = [];
  chimneySpecs.forEach((sp) => {
    const baseY = getAbyssTerrainHeight(sp.x, sp.z) - 0.55;
    const chGeo = track(createSculptedChimneyGeometry(sp.height, sp.baseRadius, sp.seed));
    const chMesh = new THREE.Mesh(chGeo, chimneyMat);
    chMesh.position.set(sp.x, baseY, sp.z);
    scene.add(chMesh);

    const glow = new THREE.Mesh(ventGlowGeo, ventGlowMat);
    glow.position.set(sp.x, baseY + sp.height - 0.12, sp.z);
    glow.scale.set(1.05, 0.58, 1.05);
    scene.add(glow);

    chimneyMeta.push({ ...sp, baseY });
  });

  // Slow thermally buoyant hydrothermal smoke plumes rising from all 6 chimney orifices (1 InstancedMesh, ZERO square edges!)
  const PUFFS_PER_CHIMNEY = 16;
  const PLUME_COUNT = chimneyMeta.length * PUFFS_PER_CHIMNEY;
  const plumeGeo = track(new THREE.PlaneGeometry(1, 1));
  const aOrigin = new Float32Array(PLUME_COUNT * 3);
  const aPhase = new Float32Array(PLUME_COUNT * 4); // x: phase, y: speed, z: baseSize, w: driftX
  const rng = mulberry32(8421);
  let pIdx = 0;
  for (let c = 0; c < chimneyMeta.length; c++) {
    const ch = chimneyMeta[c];
    const topY = ch.baseY + ch.height;
    for (let k = 0; k < PUFFS_PER_CHIMNEY; k++) {
      aOrigin[pIdx * 3] = ch.x + (rng() - 0.5) * 0.22;
      aOrigin[pIdx * 3 + 1] = topY;
      aOrigin[pIdx * 3 + 2] = ch.z + (rng() - 0.5) * 0.22;
      aPhase[pIdx * 4] = (k / PUFFS_PER_CHIMNEY) + rng() * 0.05;
      aPhase[pIdx * 4 + 1] = 0.11 + rng() * 0.04;
      aPhase[pIdx * 4 + 2] = 0.95 + rng() * 0.65;
      aPhase[pIdx * 4 + 3] = (rng() - 0.5) * 1.4;
      pIdx++;
    }
  }
  plumeGeo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(aOrigin, 3));
  plumeGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(aPhase, 4));

  const plumeMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uCloudTex: { value: library.cloudSpriteA },
      uTime: { value: 0 },
      uIncandescence: { value: 0.45 },
    },
    vertexShader: `
      attribute vec3 aOrigin;
      attribute vec4 aPhase;
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aPhase.x * 6.2831;
        float life = fract(aPhase.x + uTime * aPhase.y);
        vLife = life;
        vec3 center = aOrigin;
        center.y += pow(life, 0.88) * 6.8;
        center.x += sin(uTime * 0.45 + aPhase.x * 12.0) * (0.35 + life * 1.1) + life * aPhase.w;
        center.z += cos(uTime * 0.35 + aPhase.x * 9.0) * (0.25 + life * 0.8);
        float size = aPhase.z * (0.65 + life * 2.65);

        float rot = vSeed + life * 1.4;
        float cs = cos(rot), sn = sin(rot);
        vec2 rp = vec2(position.x * cs - position.y * sn, position.x * sn + position.y * cs);
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = center + camRight * rp.x * size + camUp * rp.y * size;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uCloudTex;
      uniform float uIncandescence;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p);
        if (r > 0.49) discard;
        // True circular radial falloff + cloudSpriteA alpha channel (ZERO square billboard artifacts!)
        float radial = pow(smoothstep(0.49, 0.06, r), 1.65);
        vec4 tex = texture2D(uCloudTex, vUv);
        float wisp = 0.55 + 0.45 * sin(p.x * 11.0 + vSeed) * cos(p.y * 11.0 - vSeed * 0.7);
        float mask = radial * (0.45 + 0.55 * tex.a) * wisp;
        float fade = smoothstep(0.0, 0.14, vLife) * smoothstep(1.0, 0.25, vLife);
        float alpha = mask * fade * 0.56;
        if (alpha < 0.008) discard;
        // Underlit orange-amber vent warmth near orifice fading to turbulent abyssal mineral soot
        float heat = exp(-vLife * 4.6);
        vec3 smokeCol = mix(vec3(0.055, 0.095, 0.145), vec3(1.35, 0.48, 0.14) * (0.85 + uIncandescence * 0.75), heat);
        gl_FragColor = vec4(smokeCol, alpha);
      }
    `,
  }));
  const plumeMesh = new THREE.InstancedMesh(plumeGeo, plumeMat, PLUME_COUNT);
  const _idMat = new THREE.Matrix4();
  for (let i = 0; i < PLUME_COUNT; i++) plumeMesh.setMatrixAt(i, _idMat);
  plumeMesh.instanceMatrix.needsUpdate = true;
  plumeMesh.frustumCulled = false;
  scene.add(plumeMesh);

  // ---- 9 TRUE 3D SCULPTED BIOLUMINESCENT JELLYFISH (ZERO POPPING, STRICT TERRAIN CLEARANCE) ----
  const bellGeo = track(createJellyfishBellGeometry());
  const tentGeo = track(createJellyfishTentaclesGeometry());

  const jellyPalettes = [
    { core: 0x20e8ff, rim: 0x62ffff },
    { core: 0xe638c4, rim: 0xff88ee },
    { core: 0x3894ff, rim: 0x80d4ff },
    { core: 0x28f2b0, rim: 0x92ffe0 },
    { core: 0x8a52ff, rim: 0xd0a8ff },
  ];

  const jellySpecs = [
    { cx: -4.6, cz: -3.2, baseY: 1.65, radX: 2.2, radZ: 1.4, speed: 0.24, phase: 0.2, scale: 1.05, pal: 0 },
    { cx: 0.2, cz: -2.4, baseY: 2.15, radX: 1.9, radZ: 1.5, speed: 0.21, phase: 1.4, scale: 1.18, pal: 1 },
    { cx: 4.8, cz: -3.6, baseY: 1.55, radX: 2.1, radZ: 1.3, speed: 0.26, phase: 2.5, scale: 0.98, pal: 2 },
    { cx: -8.6, cz: -5.4, baseY: 2.45, radX: 2.4, radZ: 1.6, speed: 0.19, phase: 3.6, scale: 1.12, pal: 3 },
    { cx: 8.8, cz: -5.8, baseY: 2.35, radX: 2.5, radZ: 1.5, speed: 0.20, phase: 4.5, scale: 1.08, pal: 4 },
    { cx: -2.4, cz: -7.6, baseY: 2.95, radX: 2.0, radZ: 1.4, speed: 0.23, phase: 0.9, scale: 0.88, pal: 2 },
    { cx: 3.1, cz: -8.0, baseY: 3.10, radX: 2.2, radZ: 1.5, speed: 0.22, phase: 2.1, scale: 0.92, pal: 0 },
    { cx: -11.5, cz: -7.2, baseY: 1.95, radX: 2.0, radZ: 1.6, speed: 0.18, phase: 5.1, scale: 0.95, pal: 1 },
    { cx: 11.4, cz: -6.8, baseY: 2.05, radX: 2.1, radZ: 1.6, speed: 0.19, phase: 3.2, scale: 0.96, pal: 3 },
  ];

  const jellyEntries = jellySpecs.map((js, idx) => {
    const pal = jellyPalettes[js.pal % jellyPalettes.length];
    const group = new THREE.Group();
    scene.add(group);

    const bellMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uOpacity: { value: 1.0 },
        uCoreCol: { value: new THREE.Color(pal.core) },
        uRimCol: { value: new THREE.Color(pal.rim) },
        uAudio: { value: 0.4 },
      },
      vertexShader: `
        uniform float uPulse;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        void main() {
          vec3 p = position;
          // Rhythmic physical bell propulsion contraction near margin
          float margin = smoothstep(0.65, -0.22, p.y);
          float radial = 1.0 + uPulse * 0.20 * margin;
          p.x *= radial;
          p.z *= radial;
          p.y *= 1.0 - uPulse * 0.10;
          vObjPos = p;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uCoreCol;
        uniform vec3 uRimCol;
        uniform float uAudio;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        void main() {
          vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fres = pow(1.0 - abs(dot(N, V)), 1.9);
          float ang = atan(vObjPos.z, vObjPos.x);
          // 8 bioluminescent comb-row canals pulsing along the bell
          float ribs = pow(0.5 + 0.5 * sin(ang * 8.0), 3.0);
          float apexGlow = exp(-length(vObjPos.xz) * 2.2) * smoothstep(-0.1, 0.55, vObjPos.y);
          float marginRing = exp(-abs(vObjPos.y + 0.16) * 14.0);
          vec3 col = mix(uCoreCol, uRimCol, fres * 0.72 + marginRing * 0.5)
                   * (0.32 + fres * 1.15 + ribs * 0.52 + apexGlow * 0.95 + marginRing * 0.95)
                   * (0.85 + uAudio * 0.75);
          float alpha = clamp((0.18 + fres * 0.72 + marginRing * 0.35) * uOpacity, 0.0, 1.0);
          gl_FragColor = vec4(col * uOpacity, alpha);
        }
      `,
    }));

    const tentMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: js.phase },
        uOpacity: { value: 1.0 },
        uCoreCol: { value: new THREE.Color(pal.core) },
        uRimCol: { value: new THREE.Color(pal.rim) },
        uAudio: { value: 0.4 },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uPhase;
        varying float vLen;
        void main() {
          vLen = uv.y;
          vec3 p = position;
          float swayAmp = pow(vLen, 1.35) * 0.42;
          float wavePhase = uTime * 2.1 - vLen * 4.2 + uPhase + uv.x * 6.283;
          p.x += sin(wavePhase) * swayAmp;
          p.z += cos(wavePhase * 0.85 + 0.7) * swayAmp * 0.85;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uOpacity;
        uniform vec3 uCoreCol;
        uniform vec3 uRimCol;
        uniform float uAudio;
        varying float vLen;
        void main() {
          float fade = (1.0 - vLen) * smoothstep(0.0, 0.08, vLen);
          vec3 col = mix(uRimCol, uCoreCol, vLen) * (0.65 + uAudio * 0.65) * fade * uOpacity;
          gl_FragColor = vec4(col, fade * 0.72 * uOpacity);
        }
      `,
    }));

    const bellMesh = new THREE.Mesh(bellGeo, bellMat);
    const tentMesh = new THREE.Mesh(tentGeo, tentMat);
    group.add(bellMesh, tentMesh);
    group.scale.setScalar(js.scale);
    return { spec: js, group, bellMat, tentMat, idx };
  });

  // Subtle suspended bioluminescent marine snow particulates
  const SNOW_COUNT = options.isSoftwareGl ? 360 : 840;
  const snowGeo = track(new THREE.BufferGeometry());
  const snowPos = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos[i * 3] = (rng() - 0.5) * 34;
    snowPos[i * 3 + 1] = -2.2 + rng() * 11.5;
    snowPos[i * 3 + 2] = 7.0 - rng() * 24;
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = track(new THREE.PointsMaterial({
    color: 0x62d8ff,
    size: 0.075,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  scene.add(new THREE.Points(snowGeo, snowMat));

  // Abyssal Lighting: pelagic top fill + submersible cool rim + warm hydrothermal vent under-lights
  const abyssTop = new THREE.DirectionalLight(0x48a8e8, 2.25);
  abyssTop.position.set(-4, 15, 12);
  scene.add(abyssTop);

  const subRim = new THREE.DirectionalLight(0x3082c8, 1.35);
  subRim.position.set(10, 6, 14);
  scene.add(subRim);

  const ventLightL = new THREE.PointLight(0xff641e, 7.2, 20, 1.6);
  ventLightL.position.set(-2.1, 1.4, -4.2);
  scene.add(ventLightL);

  const ventLightR = new THREE.PointLight(0xff7228, 7.6, 22, 1.6);
  ventLightR.position.set(1.85, 2.2, -6.4);
  scene.add(ventLightR);

  const abyssHemi = new THREE.HemisphereLight(0x286ca8, 0x3a180c, 0.92);
  scene.add(abyssHemi);

  const _lookTarget = new THREE.Vector3();
  let lastMinClearance = 2.0;

  return {
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    vFovDeg: 42,
    initialTime: 2.8,
    exposure: 1.06,
    chromatic: 0.0010,
    vignette: 0.25,
    grain: 0.013,
    anamorphic: 0.12,
    anamorphicTint: 0x52e8ff,
    bloom: { threshold: 1.30, strength: 0.42, radius: 0.38 },
    cameraConfig: {
      baseDist: 15.0,
      heroHalfWidth: 10.5,
      margin: 1.08,
      minFactor: 0.88,
      maxFactor: 1.28,
    },
    getSceneMetrics() {
      return {
        jellyCount: jellyEntries.length,
        chimneyCount: chimneyMeta.length,
        minJellyClearance: Number(lastMinClearance.toFixed(3)),
        zeroRockClipping: lastMinClearance >= 1.5,
      };
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, stageRig }) {
      const t = b.simTime;
      seabedMat.uniforms.uTime.value = t;
      seabedMat.uniforms.uIncandescence.value = b.incandescence;
      seabedMat.uniforms.uCoreFlash.value = b.coreFlash;
      plumeMat.uniforms.uTime.value = t;
      plumeMat.uniforms.uIncandescence.value = b.incandescence;

      ventGlowMat.emissiveIntensity = (2.4 + b.incandescence * 1.6 + b.coreFlash * 1.4) * (stageRig === 3 ? 0.72 : 1.0);
      ventLightL.intensity = 4.6 + b.incandescence * 3.0;
      ventLightR.intensity = 5.0 + b.incandescence * 3.2;

      // Update 9 sculpted 3D jellyfish with smooth continuous patrol, smooth fade lifecycle & strict clearance
      let minClear = 999;
      for (let i = 0; i < jellyEntries.length; i++) {
        const j = jellyEntries[i];
        const s = j.spec;
        const ang = t * s.speed + s.phase;
        const swimPulse = Math.sin(t * 2.15 + s.phase * 1.7);
        const rawX = s.cx + Math.sin(ang) * s.radX;
        const rawZ = s.cz + Math.cos(ang * 0.78) * s.radZ;
        const rawY = s.baseY + Math.sin(ang * 1.35) * 0.85 + swimPulse * 0.14;

        // Enforce strict terrain + chimney clearance (ZERO rock clipping!)
        const safe = enforceJellyfishClearance(rawX, rawY, rawZ, chimneyMeta, 1.75);
        if (safe.clearance < minClear) minClear = safe.clearance;
        j.group.position.set(safe.x, safe.y, safe.z);

        // Gentle buoyant tilt in direction of horizontal drift
        j.group.rotation.z = -Math.cos(ang) * 0.18;
        j.group.rotation.x = Math.sin(ang * 0.78) * 0.12;
        j.group.rotation.y = ang * 0.35;

        // Smooth sinusoidal bioluminescent breathing fade (strictly continuous, ZERO popping!)
        const lifecycleAlpha = 0.74 + 0.26 * Math.sin(t * 0.35 + s.phase * 2.0);
        j.bellMat.uniforms.uTime.value = t;
        j.bellMat.uniforms.uPulse.value = swimPulse;
        j.bellMat.uniforms.uOpacity.value = lifecycleAlpha;
        j.bellMat.uniforms.uAudio.value = b.energy * 0.8 + b.mid * 0.45;

        j.tentMat.uniforms.uTime.value = t;
        j.tentMat.uniforms.uOpacity.value = lifecycleAlpha;
        j.tentMat.uniforms.uAudio.value = b.energy * 0.8 + b.mid * 0.45;
      }
      lastMinClearance = minClear;

      // Recalibrated ultrawide-safe abyssal camera framing (immediately centers chimneys, seafloor & jellyfish!)
      const camFrame = computeUltrawideAbyssCamera(aspect);
      if (Math.abs(camera.fov - camFrame.vFovDeg) > 0.05) {
        camera.fov = camFrame.vFovDeg;
        camera.updateProjectionMatrix();
      }
      const orbX = Math.sin(b.slowTime * 0.14) * 1.85 + yaw * 4.5;
      const orbY = Math.max(-0.4, camFrame.posY + Math.cos(b.slowTime * 0.12) * 0.28 + pitch * 2.2);
      camera.position.set(orbX, orbY, camFrame.posZ);
      _lookTarget.set(yaw * 2.5, camFrame.lookY + pitch * 1.4, camFrame.lookZ);
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
