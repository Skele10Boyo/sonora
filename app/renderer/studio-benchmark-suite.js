// Sonora — Studio Benchmark & Neon Worlds Reference Suite
// 1:1 high-craft photorealistic & volumetric visualizers engineered with multi-pass additive
// lighting, studio-grade typography, real-time audio reactivity, and zero overlapping chrome.

import { extractLogBands } from './dynamics-tuner.js';
import { computeAdaptiveDeckRect, drawChassisShadow, drawOpticalGlassOverlay } from './brand-emblems.js';
import { deckPlateCache, resolveCanvasDpr } from './deck-plate-cache.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const SANS = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Deterministic seeded stars & 3D point clouds (zero allocations during animation)
function makeStars(count) {
  const arr = [];
  for (let i = 0; i < count; i++) {
    arr.push({
      x: hash2(i, 1.3),
      y: hash2(i, 4.7),
      r: 0.45 + hash2(i, 9.1) * 1.15,
      a: 0.25 + hash2(i, 13.7) * 0.65,
      tw: hash2(i, 19.3) * Math.PI * 2,
    });
  }
  return arr;
}

function makeTorusCloud(count, seedOff = 0) {
  const arr = [];
  for (let i = 0; i < count; i++) {
    const u = hash2(i + seedOff, 2.1) * Math.PI * 2;
    const v = hash2(i + seedOff, 5.9) * Math.PI * 2;
    const radialJitter = (hash2(i + seedOff, 8.3) - 0.5) * 0.44;
    const size = 0.55 + Math.pow(hash2(i + seedOff, 11.7), 2.2) * 2.15;
    const bright = 0.35 + hash2(i + seedOff, 15.1) * 0.65;
    const band = Math.floor(hash2(i + seedOff, 17.9) * 32);
    arr.push({ u, v, radialJitter, size, bright, band });
  }
  return arr;
}

function makeNoiseTerrain(ix, iz) {
  // Dramatic multi-ridge wireframe mountain silhouette matching the cyberpunk neon highway
  const ax = Math.abs(ix);
  const corridor = clamp((ax - 1.15) / 2.2, 0, 1);
  if (corridor <= 0.001) return 0;
  const ridge1 = Math.abs(Math.sin(ix * 0.72 + iz * 0.29) * Math.cos(iz * 0.41 - ix * 0.31));
  const ridge2 = Math.abs(Math.sin(ix * 1.45 - iz * 0.63 + 1.4)) * 0.52;
  const ridge3 = Math.sin(ix * 0.38 + iz * 0.18 + 2.2) * 0.5 + 0.5;
  const peakBoost = Math.pow(corridor, 1.32) * (1.25 + ridge3 * 1.35);
  return (ridge1 * 1.65 + ridge2) * peakBoost;
}

export class StudioBenchmarkSuite {
  constructor() {
    this.time = 0;
    this.roadScroll = 0;
    this.reelAngle = 0;
    this.platterAngle = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.fineFft = new Float32Array(96);
    this.waveBuf = new Float32Array(128);
    this.compHistory = new Float32Array(120);
    this.grHistory = new Float32Array(120);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.rmsL = 0;
    this.rmsR = 0;
    this.stereoWidth = 0.55;
    this._stars = makeStars(110);
    this._goldCloud = makeTorusCloud(2800, 0);
    this._jadeCloud = makeTorusCloud(2800, 4096);
    this._compSeeded = false;
    this._plateIds = new Set();
    this._tubeGradsKey = '';
    this._tubeGradsCtx = null;
    this._tubeGrads = null;
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    this._tubeGradsKey = '';
    this._tubeGradsCtx = null;
    this._tubeGrads = null;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19500, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    this.roadScroll += safeDt * (3.2 + this.bass * 3.8 + this.energy * 2.4);
    this.reelAngle += safeDt * (1.35 + this.energy * 1.9);
    this.platterAngle += safeDt * 1.85;

    // Fine 96-bin logarithmic FFT trace for mastering EQs
    const spec = data?.specSmooth || data?.spec;
    const att = 1 - Math.exp(-safeDt * 28);
    const rel = Math.exp(-safeDt * 9);
    for (let i = 0; i < 96; i++) {
      let target = 0;
      if (spec && spec.length > 32) {
        const u = i / 95;
        const idx = clamp(Math.floor(Math.pow(u, 1.85) * (spec.length * 0.72)) + 2, 0, spec.length - 1);
        target = clamp(spec[idx] * 1.12, 0, 1);
      } else {
        const b = Math.min(31, Math.floor((i / 96) * 32));
        target = this.bands[b];
      }
      this.fineFft[i] = target > this.fineFft[i]
        ? this.fineFft[i] + (target - this.fineFft[i]) * att
        : this.fineFft[i] * rel;
    }

    // Time-domain waveform buffer
    const tL = data?.timeL;
    const tR = data?.timeR;
    if (tL && tL.length >= 128) {
      let sumL = 0, sumR = 0, diffSum = 0;
      const stride = Math.max(1, Math.floor(tL.length / 128));
      for (let i = 0; i < 128; i++) {
        const l = tL[i * stride] || 0;
        const r = (tR && tR[i * stride]) || l;
        this.waveBuf[i] = (l + r) * 0.5;
        sumL += l * l;
        sumR += r * r;
        diffSum += (l - r) * (l - r);
      }
      const rL = Math.sqrt(sumL / 128);
      const rR = Math.sqrt(sumR / 128);
      this.rmsL += (clamp(rL * 2.4, 0, 1) - this.rmsL) * att;
      this.rmsR += (clamp(rR * 2.4, 0, 1) - this.rmsR) * att;
      const wEst = clamp(Math.sqrt(diffSum / Math.max(0.0001, sumL + sumR)) * 1.35, 0.18, 1);
      this.stereoWidth += (wEst - this.stereoWidth) * (1 - Math.exp(-safeDt * 10));
    } else {
      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const env = Math.sin(u * Math.PI);
        this.waveBuf[i] = (
          Math.sin(u * 26 + this.time * 6.5) * 0.45 +
          Math.sin(u * 58 - this.time * 11.2) * 0.25 +
          Math.sin(u * 112 + this.time * 16.0) * 0.14
        ) * env * (0.28 + this.energy * 0.65);
      }
      this.rmsL = clamp(this.energy * 0.92 + this.bass * 0.22, 0.12, 0.96);
      this.rmsR = clamp(this.energy * 0.88 + this.high * 0.24, 0.12, 0.96);
      this.stereoWidth = clamp(0.42 + this.mid * 0.34 + this.high * 0.24, 0.25, 0.96);
    }

    // Seed scrolling compressor history for rich first-frame & thumbnail appearance
    if (!this._compSeeded) {
      for (let i = 0; i < this.compHistory.length; i++) {
        const u = i / this.compHistory.length;
        const amp = 0.26 + 0.34 * Math.abs(Math.sin(u * 14.5)) + 0.22 * Math.sin(u * 33.0) * Math.sin(u * 6.2);
        this.compHistory[i] = clamp(amp, 0.12, 0.88);
        this.grHistory[i] = clamp(Math.max(0, amp - 0.42) * 1.45, 0, 0.82);
      }
      this._compSeeded = true;
    } else {
      this.compHistory.copyWithin(0, 1);
      this.grHistory.copyWithin(0, 1);
      const curAmp = clamp(0.18 + this.energy * 0.68 + this.bass * 0.22, 0.08, 0.96);
      this.compHistory[this.compHistory.length - 1] = curAmp;
      this.grHistory[this.grHistory.length - 1] = clamp(Math.max(0, curAmp - 0.44) * 1.45, 0, 0.86);
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    switch (mode) {
      case 'bench-neon-highway': return this._renderNeonHighway(ctx, w, h);
      case 'bench-vinyl-platter': return this._renderVinylPlatter(ctx, w, h);
      case 'bench-halo-ring': return this._renderHaloRing(ctx, w, h);
      case 'bench-chrome-cassette': return this._renderChromeCassette(ctx, w, h);
      case 'bench-quad-tubes': return this._renderQuadTubes(ctx, w, h);
      case 'bench-dual-curve-eq': return this._renderMasteringPlugin(ctx, w, h, 'dual');
      case 'bench-harmonic-eq': return this._renderMasteringPlugin(ctx, w, h, 'harmonic');
      case 'bench-aura-eq': return this._renderMasteringPlugin(ctx, w, h, 'aura');
      case 'bench-gold-vortex': return this._renderParticleTorus(ctx, w, h, 'gold');
      case 'bench-jade-torus': return this._renderParticleTorus(ctx, w, h, 'jade');
      case 'bench-analog-warmth': return this._renderAnalogWarmth(ctx, w, h);
      case 'bench-flux-widener': return this._renderFluxWidener(ctx, w, h);
      case 'bench-precision-comp': return this._renderPrecisionComp(ctx, w, h);
      case 'bench-reflect-reverb': return this._renderReflectReverb(ctx, w, h);
      case 'bench-equinox-phaser': return this._renderEquinoxPhaser(ctx, w, h);
      case 'bench-velvet-tube': return this._renderVelvetTube(ctx, w, h);
      case 'bench-core-comp': return this._renderCoreComp(ctx, w, h);
      case 'bench-stereo-pro': return this._renderStereoPro(ctx, w, h);
      default: return this._renderNeonHighway(ctx, w, h);
    }
  }

  // ============================================================================
  // 1. NEON HORIZON HIGHWAY — 1:1 Cyberpunk / Synthwave Perspective Neon Road
  //    Velvet purple-violet twilight sky, dual-tone cyan/magenta wireframe
  //    mountain canyon ridges, warm peach-gold outer highway rails, scrolling
  //    violet shoulder grid ribs, blazing cyan inner lane rails, and neon
  //    magenta dashed center divider racing toward the vanishing point.
  // ============================================================================
  _renderNeonHighway(ctx, w, h) {
    const cx = w * 0.5;
    const hzY = h * 0.445;

    // 1. Deep velvet midnight-violet twilight sky
    const sky = ctx.createLinearGradient(0, 0, 0, hzY + h * 0.08);
    sky.addColorStop(0.00, '#090314');
    sky.addColorStop(0.45, '#190830');
    sky.addColorStop(0.82, '#341157');
    sky.addColorStop(1.00, '#4f1b7c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hzY + h * 0.08);

    // Subtle crisp starfield in upper twilight vault
    ctx.save();
    for (let i = 0; i < this._stars.length; i++) {
      const s = this._stars[i];
      if (s.y > 0.44) continue;
      const tw = 0.55 + 0.45 * Math.sin(this.time * 1.4 + s.tw);
      ctx.fillStyle = `rgba(235, 224, 255, ${(s.a * tw * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Horizon atmospheric violet-magenta bloom centered on vanishing point
    ctx.save();
    const hGlow = ctx.createRadialGradient(cx, hzY, 4, cx, hzY, w * 0.42);
    hGlow.addColorStop(0.00, `rgba(216, 118, 255, ${(0.52 + this.bass * 0.24).toFixed(3)})`);
    hGlow.addColorStop(0.32, `rgba(146, 54, 224, ${(0.34 + this.energy * 0.14).toFixed(3)})`);
    hGlow.addColorStop(0.75, 'rgba(54, 14, 96, 0.12)');
    hGlow.addColorStop(1.00, 'rgba(10, 4, 20, 0)');
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 2. Deep dark indigo-violet ground plane beneath horizon
    const ground = ctx.createLinearGradient(0, hzY, 0, h);
    ground.addColorStop(0.00, '#220b3d');
    ground.addColorStop(0.18, '#130728');
    ground.addColorStop(0.55, '#0b051b');
    ground.addColorStop(1.00, '#070412');
    ctx.fillStyle = ground;
    ctx.fillRect(0, hzY, w, h - hzY);

    // 3. True 3D perspective wireframe mountain ridges flanking BOTH sides of the highway
    //    Lower skirts glow electric magenta-violet; high jagged peaks glow cool ice-cyan!
    const fovX = w * 0.44;
    const fovY = h * 0.50;
    const camH = 1.42;
    const zCount = 18;
    const zMin = 1.55;
    const zStep = 1.18;
    const scrollFract = this.roadScroll % zStep;
    const scrollIdx = Math.floor(this.roadScroll / zStep);
    const xCols = 11; // per side (left and right)

    const proj = (wx, wy, wz) => {
      const invZ = 1 / Math.max(0.25, wz);
      return [cx + wx * fovX * invZ, hzY + (camH - wy) * fovY * invZ];
    };

    const drawMountainSide = (sideSign) => {
      // Precompute 3D grid vertices back-to-front so occlusion hides distant mountains cleanly
      const rows = [];
      for (let zi = zCount - 1; zi >= 0; zi--) {
        const wz = zMin + zi * zStep - scrollFract;
        if (wz < 0.7) continue;
        const worldZ = (zi + scrollIdx) * zStep;
        const depthFade = clamp(1 - (wz - zMin) / (zCount * zStep * 0.96), 0.05, 1);
        const pts = [];
        for (let xi = 0; xi <= xCols; xi++) {
          const wx = sideSign * (1.28 + xi * 0.44);
          const bandIdx = clamp(Math.floor(((xi + zi) % 24) * 1.2), 0, 31);
          const audioLift = 1 + this.bands[bandIdx] * 0.32 + this.bass * 0.14;
          const elev = makeNoiseTerrain(wx, worldZ * 0.58) * audioLift;
          const [sx, sy] = proj(wx, elev, wz);
          pts.push({ sx, sy, elev, depthFade, wz });
        }
        rows.push(pts);
      }

      // Draw opaque dark twilight mountain silhouette + glowing dual-tone wireframe contours
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const nextRow = rows[r + 1];
        const fade = row[0].depthFade;

        // Subtle dark fill underneath each ridge line to occlude distant background geometry
        ctx.beginPath();
        ctx.moveTo(row[0].sx, row[0].sy);
        for (let i = 1; i < row.length; i++) ctx.lineTo(row[i].sx, row[i].sy);
        ctx.lineTo(row[row.length - 1].sx, hzY + h * 0.35);
        ctx.lineTo(row[0].sx, hzY + h * 0.35);
        ctx.closePath();
        ctx.fillStyle = `rgba(14, 5, 32, ${(0.56 * fade).toFixed(3)})`;
        ctx.fill();

        // Lateral mountain ridge polyline (color shifts smoothly from electric magenta low -> ice-cyan peaks)
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 0; i < row.length - 1; i++) {
          const p0 = row[i];
          const p1 = row[i + 1];
          const avgElev = (p0.elev + p1.elev) * 0.5;
          const cyanMix = clamp((avgElev - 0.65) / 1.35, 0, 1);
          const cr = Math.round(lerp(186, 84, cyanMix));
          const cg = Math.round(lerp(62, 206, cyanMix));
          const cb = Math.round(lerp(245, 255, cyanMix));

          // Soft neon outer aura
          ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.22 * fade).toFixed(3)})`;
          ctx.lineWidth = 4.2 * (0.45 + fade * 0.55);
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();

          // Razor-sharp wireframe core
          ctx.strokeStyle = `rgba(${Math.min(255, cr + 38)}, ${Math.min(255, cg + 38)}, 255, ${(0.78 * fade).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.75, 1.35 * (0.4 + fade * 0.6));
          ctx.stroke();
        }

        // Longitudinal receding mountain grid meridians connecting row -> nextRow
        if (nextRow) {
          for (let i = 0; i < row.length; i++) {
            const p0 = row[i];
            const p1 = nextRow[i];
            const avgElev = (p0.elev + p1.elev) * 0.5;
            const cyanMix = clamp((avgElev - 0.65) / 1.35, 0, 1);
            const cr = Math.round(lerp(174, 72, cyanMix));
            const cg = Math.round(lerp(56, 198, cyanMix));
            const cb = Math.round(lerp(238, 255, cyanMix));
            ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.52 * fade).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.65, 1.05 * (0.35 + fade * 0.65));
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy);
            ctx.lineTo(p1.sx, p1.sy);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    };

    drawMountainSide(-1);
    drawMountainSide(1);

    // 4. Perspective Synthwave Highway Deck (dark reflective surface masking canyon floor)
    const outerXBot = w * 0.455;
    const innerXBot = w * 0.168;
    const roadTopY = hzY;
    const roadBotY = h + 2;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - 2, roadTopY);
    ctx.lineTo(cx + 2, roadTopY);
    ctx.lineTo(cx + outerXBot * 1.15, roadBotY);
    ctx.lineTo(cx - outerXBot * 1.15, roadBotY);
    ctx.closePath();
    const deckG = ctx.createLinearGradient(0, roadTopY, 0, roadBotY);
    deckG.addColorStop(0.00, '#2a0f4c');
    deckG.addColorStop(0.20, '#130829');
    deckG.addColorStop(0.60, '#09071a');
    deckG.addColorStop(1.00, '#070615');
    ctx.fillStyle = deckG;
    ctx.fill();

    // Subtle cool cyan & violet asphalt sheen reflections in the center lane
    ctx.beginPath();
    ctx.moveTo(cx - 1, roadTopY);
    ctx.lineTo(cx + 1, roadTopY);
    ctx.lineTo(cx + innerXBot, roadBotY);
    ctx.lineTo(cx - innerXBot, roadBotY);
    ctx.closePath();
    const centerSheen = ctx.createLinearGradient(cx - innerXBot, roadBotY, cx + innerXBot, roadBotY);
    centerSheen.addColorStop(0.00, 'rgba(56, 208, 255, 0.14)');
    centerSheen.addColorStop(0.26, 'rgba(18, 12, 42, 0.04)');
    centerSheen.addColorStop(0.50, `rgba(218, 72, 238, ${(0.12 + this.bass * 0.08).toFixed(3)})`);
    centerSheen.addColorStop(0.74, 'rgba(18, 12, 42, 0.04)');
    centerSheen.addColorStop(1.00, 'rgba(56, 208, 255, 0.14)');
    ctx.fillStyle = centerSheen;
    ctx.fill();

    // 5. Scrolling horizontal violet-purple perspective shoulder ribs (between cyan inner & gold outer rails)
    ctx.globalCompositeOperation = 'lighter';
    const ribCount = 18;
    const ribFrac = (this.roadScroll * 0.65) % 1;
    for (let i = 0; i < ribCount; i++) {
      const zNorm = (i + (1 - ribFrac)) / ribCount; // 0 = horizon, 1 = camera
      const persp = Math.pow(zNorm, 2.35);
      const y = roadTopY + persp * (roadBotY - roadTopY);
      if (y <= roadTopY + 1.5) continue;
      const xIn = innerXBot * persp;
      const xOut = outerXBot * persp;
      const alpha = clamp(persp * 1.15, 0.06, 0.72);
      const lw = Math.max(0.8, persp * 2.8);

      // Left shoulder rib
      ctx.strokeStyle = `rgba(170, 96, 255, ${(alpha * 0.45).toFixed(3)})`;
      ctx.lineWidth = lw * 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - xOut, y);
      ctx.lineTo(cx - xIn, y);
      ctx.stroke();
      ctx.strokeStyle = `rgba(218, 165, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = lw;
      ctx.stroke();

      // Right shoulder rib
      ctx.strokeStyle = `rgba(170, 96, 255, ${(alpha * 0.45).toFixed(3)})`;
      ctx.lineWidth = lw * 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + xIn, y);
      ctx.lineTo(cx + xOut, y);
      ctx.stroke();
      ctx.strokeStyle = `rgba(218, 165, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    // Helper for ultra-crisp 3-pass volumetric neon perspective laser rails
    const drawNeonRail = (x0, y0, x1, y1, bloomRgb, midRgb, coreRgb, baseW) => {
      const glowBoost = 1 + this.bass * 0.24;
      ctx.lineCap = 'round';
      // Pass 1: wide soft bloom
      ctx.strokeStyle = `rgba(${bloomRgb}, ${(0.28 * glowBoost).toFixed(3)})`;
      ctx.lineWidth = baseW * 5.2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      // Pass 2: vivid saturated neon aura
      ctx.strokeStyle = `rgba(${midRgb}, 0.76)`;
      ctx.lineWidth = baseW * 2.1;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      // Pass 3: white-hot razor core
      ctx.strokeStyle = `rgba(${coreRgb}, 0.98)`;
      ctx.lineWidth = Math.max(1.2, baseW * 0.78);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    };

    // 6. Outer Highway Rails — blazing warm peach-gold / amber-orange
    const railW = Math.max(2.0, w * 0.0032);
    drawNeonRail(cx - 2, roadTopY, cx - outerXBot, roadBotY, '255, 146, 72', '255, 188, 118', '255, 244, 214', railW * 1.08);
    drawNeonRail(cx + 2, roadTopY, cx + outerXBot, roadBotY, '255, 146, 72', '255, 188, 118', '255, 244, 214', railW * 1.08);

    // Subtle secondary violet outer guide rail just outside gold edge
    drawNeonRail(cx - 3, roadTopY, cx - outerXBot * 1.18, roadBotY, '156, 70, 240', '186, 112, 255', '228, 198, 255', railW * 0.42);
    drawNeonRail(cx + 3, roadTopY, cx + outerXBot * 1.18, roadBotY, '156, 70, 240', '186, 112, 255', '228, 198, 255', railW * 0.42);

    // 7. Inner Highway Rails — blazing electric ice-cyan
    drawNeonRail(cx - 1, roadTopY, cx - innerXBot, roadBotY, '38, 188, 255', '94, 224, 255', '236, 252, 255', railW * 1.15);
    drawNeonRail(cx + 1, roadTopY, cx + innerXBot, roadBotY, '38, 188, 255', '94, 224, 255', '236, 252, 255', railW * 1.15);

    // 8. Center Lane Divider — glowing neon magenta perspective dashes racing toward camera
    const dashCount = 13;
    const dashFrac = (this.roadScroll * 0.92) % 1;
    for (let i = 0; i < dashCount; i++) {
      const z0 = (i + (1 - dashFrac)) / dashCount;
      const z1 = Math.min(1.04, z0 + 0.46 / dashCount);
      if (z0 <= 0.02) continue;
      const p0 = Math.pow(z0, 2.35);
      const p1 = Math.pow(z1, 2.35);
      const y0 = roadTopY + p0 * (roadBotY - roadTopY);
      const y1 = roadTopY + p1 * (roadBotY - roadTopY);
      const dw = Math.max(1.2, (p0 + p1) * 0.5 * railW * 2.1);
      drawNeonRail(cx, y0, cx, y1, '232, 42, 212', '252, 108, 242', '255, 222, 255', dw);
    }

    // Horizon vanishing-point star sparkle
    const vpR = Math.max(14, w * 0.032) * (1 + this.bass * 0.35);
    const vpG = ctx.createRadialGradient(cx, roadTopY, 1, cx, roadTopY, vpR);
    vpG.addColorStop(0, 'rgba(255, 236, 255, 0.95)');
    vpG.addColorStop(0.35, 'rgba(210, 120, 255, 0.48)');
    vpG.addColorStop(1, 'rgba(130, 40, 220, 0)');
    ctx.fillStyle = vpG;
    ctx.beginPath();
    ctx.arc(cx, roadTopY, vpR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ============================================================================
  // 2. REFERENCE VINYL PLATTER — Macro Studio Micro-Groove LP Platter
  // ============================================================================
  _renderVinylPlatter(ctx, w, h) {
    const bg = ctx.createRadialGradient(w * 0.48, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#17161a');
    bg.addColorStop(0.65, '#0b0b0e');
    bg.addColorStop(1, '#050507');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.42;

    // Grounded soft plinth shadow
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.04, r * 1.03, 0, Math.PI * 2);
    ctx.fill();

    // Brushed aluminum strobe platter rim
    const rimG = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rimG.addColorStop(0, '#a6adb8');
    rimG.addColorStop(0.5, '#3b414c');
    rimG.addColorStop(1, '#12141a');
    ctx.fillStyle = rimG;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.018, 0, Math.PI * 2);
    ctx.fill();

    // Deep jet-black vinyl disc
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Anisotropic studio specular sheen wedges rotating gently
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const sheenAng = -0.62 + Math.sin(this.time * 0.35) * 0.08;
    for (let s = 0; s < 2; s++) {
      const a = sheenAng + s * Math.PI;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      const wg = ctx.createLinearGradient(0, -r * 0.32, 0, r * 0.32);
      wg.addColorStop(0, 'rgba(255,255,255,0)');
      wg.addColorStop(0.45, `rgba(235, 224, 205, ${(0.12 + this.high * 0.07).toFixed(3)})`);
      wg.addColorStop(0.50, `rgba(255, 248, 232, ${(0.24 + this.energy * 0.10).toFixed(3)})`);
      wg.addColorStop(0.55, `rgba(235, 224, 205, ${(0.12 + this.high * 0.07).toFixed(3)})`);
      wg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, -0.34, 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 48 concentric precision micro-grooves modulated subtly by audio spectrum
    for (let g = 0; g < 48; g++) {
      const u = g / 47;
      const gr = r * (0.37 + u * 0.61);
      const bVal = this.bands[g % 32];
      const isTrackGap = g === 14 || g === 28 || g === 39;
      ctx.strokeStyle = isTrackGap
        ? 'rgba(255, 245, 225, 0.16)'
        : `rgba(215, 210, 200, ${(0.045 + bVal * 0.085).toFixed(3)})`;
      ctx.lineWidth = isTrackGap ? 1.5 : 0.75;
      ctx.beginPath();
      ctx.arc(cx, cy, gr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Champagne-gold & obsidian reference center label
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.platterAngle);
    const lblR = r * 0.33;
    const lblG = ctx.createRadialGradient(-lblR * 0.25, -lblR * 0.25, 2, 0, 0, lblR);
    lblG.addColorStop(0, '#f3d498');
    lblG.addColorStop(0.55, '#c69346');
    lblG.addColorStop(1, '#6f4e1c');
    ctx.fillStyle = lblG;
    ctx.beginPath();
    ctx.arc(0, 0, lblR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(18, 14, 8, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, lblR * 0.84, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = `700 ${Math.max(8, Math.round(lblR * 0.19))}px ${MONO}`;
    ctx.fillStyle = '#181208';
    ctx.textAlign = 'center';
    ctx.fillText('SONORA MASTER', 0, -lblR * 0.34);
    ctx.font = `600 ${Math.max(7, Math.round(lblR * 0.13))}px ${MONO}`;
    ctx.fillText('33⅓ RPM · DIRECT', 0, lblR * 0.48);

    // Machined chrome center spindle
    const spG = ctx.createRadialGradient(-2, -2, 0.5, 0, 0, lblR * 0.13);
    spG.addColorStop(0, '#ffffff');
    spG.addColorStop(0.55, '#9ca3af');
    spG.addColorStop(1, '#111827');
    ctx.fillStyle = spG;
    ctx.beginPath();
    ctx.arc(0, 0, lblR * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sleek brushed-titanium tonearm silhouette on right
    const pivX = cx + r * 1.18;
    const pivY = cy - r * 0.62;
    const tipX = cx + r * 0.62;
    const tipY = cy + r * 0.34;
    if (pivX < w - 12) {
      ctx.strokeStyle = 'rgba(200, 208, 220, 0.55)';
      ctx.lineWidth = Math.max(3, r * 0.028);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pivX, pivY);
      ctx.quadraticCurveTo(pivX - r * 0.12, cy - r * 0.02, tipX, tipY);
      ctx.stroke();
      ctx.fillStyle = '#262b35';
      ctx.beginPath();
      ctx.arc(pivX, pivY, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(235, 240, 248, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // ============================================================================
  // 3. HALO WAVEFORM RING — Prismatic Rainbow Circle + Radial Rays + Cyan Scope
  // ============================================================================
  _renderHaloRing(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minD = Math.min(w, h);
    const ringR = minD * 0.255;

    const bg = ctx.createRadialGradient(cx, cy, ringR * 0.15, cx, cy, Math.max(w, h) * 0.65);
    bg.addColorStop(0, '#14151c');
    bg.addColorStop(0.55, '#0b0c10');
    bg.addColorStop(1, '#060709');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Delicate radial prismatic particle starburst rays around the circular halo
    const rays = 144;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 - Math.PI * 0.5;
      const hue = (i / rays) * 360 + 25;
      const bVal = this.bands[Math.floor((i / rays) * 32) % 32];
      const innerR = ringR * 1.03;
      const len = minD * (0.04 + bVal * 0.13 + (i % 3 === 0 ? 0.035 : 0));
      const x0 = cx + Math.cos(a) * innerR;
      const y0 = cy + Math.sin(a) * innerR;
      const x1 = cx + Math.cos(a) * (innerR + len);
      const y1 = cy + Math.sin(a) * (innerR + len);
      ctx.strokeStyle = `hsla(${hue % 360}, 86%, 68%, ${(0.18 + bVal * 0.48).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      // Fine floating dust spark at ray tip
      if (i % 2 === 0) {
        const dr = innerR + len + minD * (0.015 + hash2(i, 3.1) * 0.045);
        ctx.fillStyle = `hsla(${hue % 360}, 92%, 78%, ${(0.25 + bVal * 0.55).toFixed(3)})`;
        ctx.fillRect(cx + Math.cos(a) * dr - 0.8, cy + Math.sin(a) * dr - 0.8, 1.6, 1.6);
      }
    }

    // Crisp multi-pass prismatic iridescent rainbow ring
    const segs = 120;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1.15) / segs) * Math.PI * 2;
      const hue = (i / segs) * 360 + 20;
      const bVal = this.bands[i % 32];
      const rad = ringR + bVal * minD * 0.008;

      ctx.strokeStyle = `hsla(${hue % 360}, 94%, 64%, 0.28)`;
      ctx.lineWidth = 9.0;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.stroke();

      ctx.strokeStyle = `hsla(${hue % 360}, 98%, 74%, 0.94)`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.stroke();
    }

    // Crisp horizontal cyan-white live oscilloscope waveform slicing across the full diameter
    const spanW = minD * 1.12;
    const startX = cx - spanW * 0.5;
    const traceWave = (lw, col) => {
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const x = startX + u * spanW;
        const win = Math.sin(u * Math.PI);
        const insideBoost = Math.abs(x - cx) < ringR ? 1.0 : 0.42;
        const y = cy + this.waveBuf[i] * minD * 0.24 * win * insideBoost;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    traceWave(7.0, 'rgba(64, 212, 255, 0.24)');
    traceWave(2.6, 'rgba(130, 232, 255, 0.85)');
    traceWave(1.15, 'rgba(244, 252, 255, 0.98)');
    ctx.restore();
  }

  // ============================================================================
  // 4. TYPE II CHROME CASSETTE — Photorealistic Studio Macro Audio Cassette
  // ============================================================================
  _renderChromeCassette(ctx, w, h) {
    const presetId = 'bench-chrome-cassette';
    this._plateIds.add(presetId);
    const dpr = resolveCanvasDpr(ctx);

    const drawStaticPlate = (pctx) => {
      // Deep studio darkroom backdrop with subtle warm overhead spotlight
      const bg = pctx.createRadialGradient(w * 0.5, h * 0.35, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      bg.addColorStop(0, '#1e2026');
      bg.addColorStop(0.55, '#0e1014');
      bg.addColorStop(1, '#06070a');
      pctx.fillStyle = bg;
      pctx.fillRect(0, 0, w, h);

      // Authentic 1.58:1 Compact Cassette proportions
      const maxW = w * 0.72;
      const maxH = h * 0.74;
      let cw = maxW;
      let ch = cw / 1.58;
      if (ch > maxH) {
        ch = maxH;
        cw = ch * 1.58;
      }
      const cx = (w - cw) * 0.5;
      const cy = (h - ch) * 0.5;
      const rad = Math.max(10, cw * 0.026);

      drawChassisShadow(pctx, cx, cy, cw, ch, rad);

      // Outer molded dark-charcoal cassette shell with studio bevel
      const shellG = pctx.createLinearGradient(cx, cy, cx, cy + ch);
      shellG.addColorStop(0.00, '#3a3d44');
      shellG.addColorStop(0.08, '#26282d');
      shellG.addColorStop(0.88, '#1b1d22');
      shellG.addColorStop(1.00, '#121318');
      pctx.fillStyle = shellG;
      pctx.beginPath();
      pctx.roundRect(cx, cy, cw, ch, rad);
      pctx.fill();
      pctx.strokeStyle = 'rgba(255,255,255,0.16)';
      pctx.lineWidth = 1.4;
      pctx.stroke();

      // Inner recessed faceplate panel
      const px = cx + cw * 0.055;
      const py = cy + ch * 0.08;
      const pw = cw * 0.89;
      const ph = ch * 0.64;
      pctx.fillStyle = '#14161b';
      pctx.beginPath();
      pctx.roundRect(px, py, pw, ph, rad * 0.55);
      pctx.fill();

      // Signature brushed champagne-gold cassette label strip
      const lblG = pctx.createLinearGradient(px, py, px + pw, py + ph);
      lblG.addColorStop(0.00, '#dfd4be');
      lblG.addColorStop(0.32, '#c5b494');
      lblG.addColorStop(0.70, '#a89472');
      lblG.addColorStop(1.00, '#8d7a5c');
      pctx.fillStyle = lblG;
      pctx.beginPath();
      pctx.roundRect(px + 3, py + 3, pw - 6, ph - 6, rad * 0.42);
      pctx.fill();

      // Matte dark header stripe across top of gold label
      const hdrH = ph * 0.22;
      pctx.fillStyle = '#1c1d21';
      pctx.beginPath();
      pctx.roundRect(px + 3, py + 3, pw - 6, hdrH, [rad * 0.42, rad * 0.42, 0, 0]);
      pctx.fill();

      // Crisp side-A badge & studio silkscreen typography
      const badgeW = Math.max(22, cw * 0.052);
      pctx.fillStyle = '#e7dcc5';
      pctx.beginPath();
      pctx.roundRect(px + cw * 0.032, py + hdrH * 0.24, badgeW, hdrH * 0.62, 3);
      pctx.fill();
      pctx.font = `800 ${Math.max(10, Math.round(hdrH * 0.48))}px ${SANS}`;
      pctx.fillStyle = '#141518';
      pctx.textAlign = 'center';
      pctx.textBaseline = 'middle';
      pctx.fillText('A', px + cw * 0.032 + badgeW * 0.5, py + hdrH * 0.56);

      pctx.textAlign = 'left';
      pctx.fillStyle = '#ece3d0';
      pctx.font = `700 ${Math.max(8, Math.round(hdrH * 0.30))}px ${MONO}`;
      pctx.fillText('SONORA CrO₂ 90', px + cw * 0.032 + badgeW + 10, py + hdrH * 0.56);
      if (cw >= 320) {
        pctx.textAlign = 'right';
        pctx.fillStyle = '#bfa87e';
        pctx.fillText('TYPE II · HIGH BIAS', px + pw - cw * 0.032, py + hdrH * 0.56);
      }
      pctx.textBaseline = 'alphabetic';

      // Wide recessed smoked-acrylic reel bay window
      const wx = px + pw * 0.11;
      const wy = py + hdrH + ph * 0.11;
      const ww = pw * 0.78;
      const wh = ph * 0.52;
      pctx.fillStyle = '#090a0d';
      pctx.beginPath();
      pctx.roundRect(wx, wy, ww, wh, wh * 0.46);
      pctx.fill();
      pctx.strokeStyle = 'rgba(20, 16, 10, 0.75)';
      pctx.lineWidth = 2.2;
      pctx.stroke();

      // Static ferric-chrome magnetic tape packs wound beneath rotating hubs
      const hubY = wy + wh * 0.5;
      const hubR = wh * 0.36;
      const hubs = [
        { x: wx + ww * 0.24, packMul: 2.05, speed: 1.0 },
        { x: wx + ww * 0.76, packMul: 1.62, speed: 1.24 },
      ];
      pctx.save();
      pctx.beginPath();
      pctx.roundRect(wx + 2, wy + 2, ww - 4, wh - 4, wh * 0.44);
      pctx.clip();
      for (const hObj of hubs) {
        const pkG = pctx.createRadialGradient(hObj.x, hubY, hubR * 0.9, hObj.x, hubY, hubR * hObj.packMul);
        pkG.addColorStop(0, '#2a221d');
        pkG.addColorStop(0.65, '#191412');
        pkG.addColorStop(1, '#0e0b0a');
        pctx.fillStyle = pkG;
        pctx.beginPath();
        pctx.arc(hObj.x, hubY, hubR * hObj.packMul, 0, Math.PI * 2);
        pctx.fill();
        pctx.strokeStyle = 'rgba(180, 145, 110, 0.22)';
        pctx.lineWidth = 1;
        for (let t = 1; t <= 4; t++) {
          pctx.beginPath();
          pctx.arc(hObj.x, hubY, hubR * (1 + (hObj.packMul - 1) * (t / 4)), 0, Math.PI * 2);
          pctx.stroke();
        }
      }

      // Center transparent calibrated tape-remaining window
      const midW = ww * 0.26;
      const midH = wh * 0.56;
      const midX = wx + (ww - midW) * 0.5;
      pctx.fillStyle = 'rgba(18, 22, 28, 0.92)';
      pctx.beginPath();
      pctx.roundRect(midX, hubY - midH * 0.5, midW, midH, 4);
      pctx.fill();
      pctx.strokeStyle = 'rgba(218, 198, 162, 0.38)';
      pctx.lineWidth = 1;
      pctx.stroke();
      for (let k = 0; k <= 8; k++) {
        const tx = midX + 8 + (k / 8) * (midW - 16);
        const tall = k % 4 === 0 ? midH * 0.36 : midH * 0.20;
        pctx.beginPath();
        pctx.moveTo(tx, hubY - tall * 0.5);
        pctx.lineTo(tx, hubY + tall * 0.5);
        pctx.stroke();
      }
      pctx.restore();

      drawOpticalGlassOverlay(pctx, wx, wy, ww, wh, wh * 0.46, 0.14);

      // Lower cassette embossed trapezoidal capstan bridge
      const trapW = cw * 0.68;
      const trapH = ch * 0.20;
      const trapX = cx + (cw - trapW) * 0.5;
      const trapY = cy + ch - trapH;
      const trapG = pctx.createLinearGradient(0, trapY, 0, trapY + trapH);
      trapG.addColorStop(0, '#2d3037');
      trapG.addColorStop(1, '#191b20');
      pctx.fillStyle = trapG;
      pctx.beginPath();
      pctx.moveTo(trapX + trapW * 0.07, trapY);
      pctx.lineTo(trapX + trapW * 0.93, trapY);
      pctx.lineTo(trapX + trapW, trapY + trapH);
      pctx.lineTo(trapX, trapY + trapH);
      pctx.closePath();
      pctx.fill();
      pctx.strokeStyle = 'rgba(255,255,255,0.12)';
      pctx.lineWidth = 1.2;
      pctx.stroke();

      // Precision capstan guide holes + 4 corner Phillips screws
      const holeY = trapY + trapH * 0.56;
      for (const hx of [trapX + trapW * 0.22, trapX + trapW * 0.78]) {
        pctx.fillStyle = '#07080a';
        pctx.beginPath();
        pctx.arc(hx, holeY, Math.max(5, ch * 0.032), 0, Math.PI * 2);
        pctx.fill();
        pctx.strokeStyle = 'rgba(255,255,255,0.18)';
        pctx.lineWidth = 1;
        pctx.stroke();
      }
      const scOff = Math.max(12, cw * 0.035);
      for (const [sx, sy] of [
        [cx + scOff, cy + scOff],
        [cx + cw - scOff, cy + scOff],
        [cx + scOff, cy + ch - scOff],
        [cx + cw - scOff, cy + ch - scOff],
      ]) {
        pctx.fillStyle = '#0d0f13';
        pctx.beginPath();
        pctx.arc(sx, sy, Math.max(4, cw * 0.011), 0, Math.PI * 2);
        pctx.fill();
        pctx.strokeStyle = 'rgba(220,224,232,0.34)';
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.moveTo(sx - 3, sy); pctx.lineTo(sx + 3, sy);
        pctx.moveTo(sx, sy - 3); pctx.lineTo(sx, sy + 3);
        pctx.stroke();
      }

      return { hubY, hubR, hubs, midX, midW, midH };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w, h, dpr, variantKey: 'v1' }, drawStaticPlate);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStaticPlate(ctx);
    }

    // Stage 2: Rotating 6-tooth drive hubs + live warm-amber tape level LED bar
    // (Vector hub stays below Chromium's large-sprite 4K batch-flush cliff.)
    for (let i = 0; i < L.hubs.length; i++) {
      const hObj = L.hubs[i];
      ctx.save();
      ctx.translate(hObj.x, L.hubY);
      ctx.rotate(this.reelAngle * hObj.speed);
      ctx.fillStyle = '#e7e5e0';
      ctx.beginPath();
      ctx.arc(0, 0, L.hubR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d0f14';
      ctx.beginPath();
      ctx.arc(0, 0, L.hubR * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e7e5e0';
      for (let t = 0; t < 6; t++) {
        ctx.rotate(Math.PI / 3);
        ctx.fillRect(L.hubR * 0.36, -L.hubR * 0.11, L.hubR * 0.34, L.hubR * 0.22);
      }
      ctx.restore();
    }

    const barW = (L.midW - 16) * clamp(this.energy * 1.15, 0.08, 1);
    ctx.fillStyle = 'rgba(240, 176, 86, 0.85)';
    ctx.fillRect(L.midX + 8, L.hubY + L.midH * 0.28, barW, 3);
  }

  // ============================================================================
  // 5. QUAD NIXIE & VACUUM TUBES — 4 Photorealistic Glowing Glass Audio Tubes
  // ============================================================================
  _renderQuadTubes(ctx, w, h) {
    const presetId = 'bench-quad-tubes';
    this._plateIds.add(presetId);
    const dpr = resolveCanvasDpr(ctx);

    const tubeSpecs = [
      { col: '#34f5b8', core: '#d8fff2', rgb: '52, 245, 184', glyph: 'I', band: 3 },
      { col: '#38d0ff', core: '#e0f8ff', rgb: '56, 208, 255', glyph: 'V', band: 10 },
      { col: '#ff8a34', core: '#fff0d4', rgb: '255, 138, 52', glyph: 'A', band: 17 },
      { col: '#ff6426', core: '#ffe6c8', rgb: '255, 100, 38', glyph: 'Ω', band: 24 },
    ];

    const drawStaticPlate = (pctx) => {
      const floorY = h * 0.79;
      const bg = pctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#07080c');
      bg.addColorStop(0.74, '#0c0d12');
      bg.addColorStop(0.80, '#14151c');
      bg.addColorStop(1, '#050608');
      pctx.fillStyle = bg;
      pctx.fillRect(0, 0, w, h);

      // Horizon line of reflective glass table
      pctx.strokeStyle = 'rgba(255,255,255,0.08)';
      pctx.lineWidth = 1;
      pctx.beginPath();
      pctx.moveTo(0, floorY);
      pctx.lineTo(w, floorY);
      pctx.stroke();

      const tubeW = clamp(w * 0.115, 42, 128);
      const tubeH = clamp(h * 0.56, 140, 440);
      const gap = tubeW * 0.58;
      const totalW = tubeSpecs.length * tubeW + (tubeSpecs.length - 1) * gap;
      const startX = (w - totalW) * 0.5;
      const topY = floorY - tubeH;
      const baseH = tubeH * 0.11;
      const domeR = tubeW * 0.48;
      const meshTop = topY + tubeH * 0.22;
      const meshBot = floorY - baseH - tubeH * 0.08;
      const tubes = [];

      for (let i = 0; i < tubeSpecs.length; i++) {
        const tx = startX + i * (tubeW + gap);
        const tcx = tx + tubeW * 0.5;
        const tcy = topY + tubeH * 0.52;
        tubes.push({ tx, tcx, tcy });

        // Ceramic & brass tube socket base
        const baseG = pctx.createLinearGradient(tx, 0, tx + tubeW, 0);
        baseG.addColorStop(0, '#181a20');
        baseG.addColorStop(0.45, '#3b3e48');
        baseG.addColorStop(1, '#121318');
        pctx.fillStyle = baseG;
        pctx.beginPath();
        pctx.roundRect(tx - 3, floorY - baseH, tubeW + 6, baseH, [4, 4, 2, 2]);
        pctx.fill();

        // Glass borosilicate dome envelope + internal hexagonal mesh
        pctx.save();
        pctx.beginPath();
        pctx.moveTo(tx, floorY - baseH);
        pctx.lineTo(tx, topY + domeR);
        pctx.arc(tcx, topY + domeR, domeR, Math.PI, 0);
        pctx.lineTo(tx + tubeW, floorY - baseH);
        pctx.closePath();

        const glassFill = pctx.createLinearGradient(tx, 0, tx + tubeW, 0);
        glassFill.addColorStop(0.00, 'rgba(190, 210, 235, 0.14)');
        glassFill.addColorStop(0.18, 'rgba(18, 20, 26, 0.78)');
        glassFill.addColorStop(0.50, 'rgba(10, 12, 16, 0.86)');
        glassFill.addColorStop(0.84, 'rgba(22, 26, 34, 0.72)');
        glassFill.addColorStop(1.00, 'rgba(210, 226, 245, 0.18)');
        pctx.fillStyle = glassFill;
        pctx.fill();
        pctx.clip();

        pctx.strokeStyle = 'rgba(160, 168, 180, 0.16)';
        pctx.lineWidth = 0.85;
        pctx.beginPath();
        for (let y = meshTop; y <= meshBot; y += 9) {
          pctx.moveTo(tx + tubeW * 0.16, y);
          pctx.lineTo(tx + tubeW * 0.84, y);
        }
        for (let x = tx + tubeW * 0.22; x <= tx + tubeW * 0.78; x += 10) {
          pctx.moveTo(x, meshTop);
          pctx.lineTo(x, meshBot);
        }
        pctx.stroke();

        // Crisp specular glass rim highlights
        const specL = pctx.createLinearGradient(tx + 3, 0, tx + tubeW * 0.22, 0);
        specL.addColorStop(0, 'rgba(255,255,255,0.34)');
        specL.addColorStop(1, 'rgba(255,255,255,0)');
        pctx.fillStyle = specL;
        pctx.fillRect(tx + 3, topY + domeR * 0.5, tubeW * 0.18, tubeH * 0.8);
        pctx.fillStyle = 'rgba(255,255,255,0.18)';
        pctx.fillRect(tx + tubeW - 6, topY + domeR * 0.6, 3, tubeH * 0.74);
        pctx.restore();

        // Outer borosilicate outline + top vacuum seal tip
        pctx.strokeStyle = 'rgba(220, 232, 248, 0.28)';
        pctx.lineWidth = 1.2;
        pctx.beginPath();
        pctx.moveTo(tx, floorY - baseH);
        pctx.lineTo(tx, topY + domeR);
        pctx.arc(tcx, topY + domeR, domeR, Math.PI, 0);
        pctx.lineTo(tx + tubeW, floorY - baseH);
        pctx.stroke();

        pctx.fillStyle = 'rgba(210, 224, 240, 0.26)';
        pctx.beginPath();
        pctx.moveTo(tcx - 5, topY + 2);
        pctx.quadraticCurveTo(tcx, topY - 12, tcx + 5, topY + 2);
        pctx.fill();
      }

      return { floorY, tubeW, tubeH, topY, baseH, meshTop, meshBot, tubes };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w, h, dpr, variantKey: 'v1' }, drawStaticPlate);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStaticPlate(ctx);
    }

    // Cache per-dimension gradients so Stage 2 allocates zero gradients per frame
    const gKey = `${w | 0}x${h | 0}`;
    if (this._tubeGradsKey !== gKey || this._tubeGradsCtx !== ctx || !this._tubeGrads) {
      this._tubeGradsKey = gKey;
      this._tubeGradsCtx = ctx;
      this._tubeGrads = tubeSpecs.map((spec, i) => {
        const { tcx, tcy } = L.tubes[i];
        const aura = ctx.createRadialGradient(tcx, tcy, L.tubeW * 0.08, tcx, tcy, L.tubeW * 1.45);
        aura.addColorStop(0, `rgba(${spec.rgb}, 0.34)`);
        aura.addColorStop(0.5, `rgba(${spec.rgb}, 0.10)`);
        aura.addColorStop(1, 'rgba(0,0,0,0)');

        const refG = ctx.createRadialGradient(tcx, L.floorY + L.tubeH * 0.11, 2, tcx, L.floorY + L.tubeH * 0.11, L.tubeW * 0.95);
        refG.addColorStop(0, `rgba(${spec.rgb}, 0.28)`);
        refG.addColorStop(1, 'rgba(0,0,0,0)');

        const filG = ctx.createLinearGradient(0, L.meshTop, 0, L.meshBot);
        filG.addColorStop(0, spec.core);
        filG.addColorStop(0.45, spec.col);
        filG.addColorStop(1, `rgba(${spec.rgb}, 0.12)`);

        return { aura, refG, filG };
      });
    }

    // Stage 2: Additive volumetric aura, floor reflection pool, filament column & zero-shadowBlur glowing glyph
    // (Cached gradients avoid >256px canvas sprite flushes at 4K.)
    ctx.globalCompositeOperation = 'lighter';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glyphFont = `300 ${Math.round(L.tubeW * 0.72)}px ${MONO}`;
    const filW = L.tubeW * 0.32;
    const filOffX = L.tubeW * 0.16;
    const meshH = L.meshBot - L.meshTop;
    const auraR = L.tubeW * 1.45;
    const refRy = L.tubeH * 0.11;
    const refY = L.floorY + L.tubeH * 0.10;
    const refRx = L.tubeW * 0.72;
    ctx.font = glyphFont;
    ctx.lineJoin = 'round';

    for (let i = 0; i < tubeSpecs.length; i++) {
      const spec = tubeSpecs[i];
      const { tcx, tcy } = L.tubes[i];
      const grads = this._tubeGrads[i];
      const lv = clamp(0.32 + this.bands[spec.band] * 0.72, 0.25, 1);

      ctx.globalAlpha = lv;
      ctx.fillStyle = grads.aura;
      ctx.beginPath();
      ctx.arc(tcx, tcy, auraR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = grads.refG;
      ctx.beginPath();
      ctx.ellipse(tcx, refY, refRx, refRy, 0, 0, Math.PI * 2);
      ctx.fill();

      const barH = meshH * (0.35 + lv * 0.62);
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = grads.filG;
      ctx.fillRect(tcx - filOffX, L.meshBot - barH, filW, barH);

      ctx.strokeStyle = spec.col;
      ctx.globalAlpha = 0.22 * lv;
      ctx.lineWidth = 10;
      ctx.strokeText(spec.glyph, tcx, tcy);
      ctx.globalAlpha = 0.42 * lv;
      ctx.lineWidth = 4;
      ctx.strokeText(spec.glyph, tcx, tcy);
      ctx.globalAlpha = 1;
      ctx.fillStyle = spec.core;
      ctx.fillText(spec.glyph, tcx, tcy);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // ============================================================================
  // 6, 7 & 12. MASTERING EQ PLUGINS — Dual-Curve EQ, Harmonic Band EQ, Aura Linear Phase EQ
  // ============================================================================
  _renderMasteringPlugin(ctx, w, h, variant) {
    // Deep matte studio darkroom background
    ctx.fillStyle = '#090a0d';
    ctx.fillRect(0, 0, w, h);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.72, padX: 0.06, padY: 0.08 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 12);

    // Floating dark graphite VST plugin chassis
    const bodyG = ctx.createLinearGradient(rx, ry, rx, ry + rh);
    bodyG.addColorStop(0, '#1d2026');
    bodyG.addColorStop(0.08, '#14161b');
    bodyG.addColorStop(1, '#0e1014');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Titlebar
    const tbH = Math.max(24, rh * 0.082);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.beginPath();
    ctx.roundRect(rx + 1, ry + 1, rw - 2, tbH, [11, 11, 0, 0]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(rx, ry + tbH);
    ctx.lineTo(rx + rw, ry + tbH);
    ctx.stroke();

    const titles = {
      dual: 'Mastering EQ · Dual-Curve Reference',
      harmonic: 'Harmonic Band · Multi-Slope Mastering EQ',
      aura: 'Aura Linear Phase EQ · Fabrik Mastering',
    };
    ctx.font = `600 ${Math.max(10, Math.round(tbH * 0.44))}px ${SANS}`;
    ctx.fillStyle = '#e5e7eb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(titles[variant] || titles.aura, rx + rw * 0.5, ry + tbH * 0.52);
    ctx.textBaseline = 'alphabetic';

    // Graph area + right-side stereo output meter
    const padX = Math.max(26, rw * 0.048);
    const meterW = Math.max(28, rw * 0.056);
    const footH = Math.max(58, rh * 0.22);
    const gx = rx + padX;
    const gy = ry + tbH + 14;
    const gw = rw - padX - meterW - 22;
    const gh = rh - tbH - footH - 28;

    // Analyzer dark recessed screen
    ctx.fillStyle = '#090b0f';
    ctx.beginPath();
    ctx.roundRect(gx, gy, gw, gh, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Logarithmic frequency grid & dB scale
    const freqLabels = ['20', '50', '100', '200', '500', '1k', '2k', '5k', '10k', '20k'];
    const dbLabels = ['+12', '+8', '+4', '0', '-4', '-8', '-12'];
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(gx, gy, gw, gh, 6);
    ctx.clip();

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 0; i < freqLabels.length; i++) {
      const fx = gx + (i / (freqLabels.length - 1)) * gw;
      ctx.beginPath();
      ctx.moveTo(fx, gy);
      ctx.lineTo(fx, gy + gh);
      ctx.stroke();
    }
    for (let i = 0; i < dbLabels.length; i++) {
      const fy = gy + (i / (dbLabels.length - 1)) * gh;
      ctx.strokeStyle = i === 3 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.055)';
      ctx.beginPath();
      ctx.moveTo(gx, fy);
      ctx.lineTo(gx + gw, fy);
      ctx.stroke();
    }

    // Fine real-time FFT spectrum trace underneath curves
    ctx.beginPath();
    ctx.moveTo(gx, gy + gh);
    for (let i = 0; i < 96; i++) {
      const u = i / 95;
      const sx = gx + u * gw;
      const sy = gy + gh - this.fineFft[i] * gh * 0.78;
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(gx + gw, gy + gh);
    ctx.closePath();
    const fftFill = ctx.createLinearGradient(0, gy, 0, gy + gh);
    fftFill.addColorStop(0, variant === 'harmonic' ? 'rgba(130, 146, 255, 0.32)' : 'rgba(190, 204, 224, 0.22)');
    fftFill.addColorStop(1, 'rgba(30, 36, 48, 0.04)');
    ctx.fillStyle = fftFill;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const u = i / 95;
      const sx = gx + u * gw;
      const sy = gy + gh - this.fineFft[i] * gh * 0.78;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = variant === 'harmonic' ? 'rgba(165, 178, 255, 0.72)' : 'rgba(215, 224, 238, 0.56)';
    ctx.lineWidth = 1.15;
    ctx.stroke();

    const zeroY = gy + gh * 0.5;
    const drawBandCurve = (evalFn, strokeCol, fillTop, fillBot, nodes) => {
      ctx.beginPath();
      ctx.moveTo(gx, zeroY);
      for (let i = 0; i <= 96; i++) {
        const u = i / 96;
        const db = evalFn(u);
        const px = gx + u * gw;
        const py = zeroY - (db / 12) * (gh * 0.44);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(gx + gw, zeroY);
      ctx.closePath();
      const fg = ctx.createLinearGradient(0, gy, 0, gy + gh);
      fg.addColorStop(0, fillTop);
      fg.addColorStop(0.5, fillBot);
      fg.addColorStop(1, fillTop);
      ctx.fillStyle = fg;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const u = i / 96;
        const db = evalFn(u);
        const px = gx + u * gw;
        const py = zeroY - (db / 12) * (gh * 0.44);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      for (const u of nodes) {
        const nx = gx + u * gw;
        const ny = zeroY - (evalFn(u) / 12) * (gh * 0.44);
        ctx.fillStyle = '#0c0f16';
        ctx.beginPath();
        ctx.arc(nx, ny, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    };

    if (variant === 'dual') {
      // Amber warmth bell + cool teal air curve
      const bBoost = 3.2 + this.bass * 3.8;
      const mDip = -2.6 - this.mid * 2.2;
      const hLift = 2.8 + this.high * 3.4;
      drawBandCurve(
        (u) => bBoost * Math.exp(-Math.pow((u - 0.24) / 0.14, 2)) + mDip * Math.exp(-Math.pow((u - 0.56) / 0.16, 2)),
        '#f5b041', 'rgba(245, 176, 65, 0.34)', 'rgba(245, 176, 65, 0.04)', [0.24, 0.56]
      );
      drawBandCurve(
        (u) => hLift / (1 + Math.exp(-(u - 0.72) * 14)),
        '#38d0ff', 'rgba(56, 208, 255, 0.34)', 'rgba(56, 208, 255, 0.04)', [0.76]
      );
    } else if (variant === 'harmonic') {
      // Gold low peak + vivid emerald mid peak + sapphire high air
      const gA = 4.6 + this.bass * 3.6;
      const eA = 5.4 + this.mid * 3.8;
      const vA = -3.0 + this.high * 3.2;
      drawBandCurve(
        (u) => gA * Math.exp(-Math.pow((u - 0.20) / 0.11, 2)),
        '#fbbf24', 'rgba(251, 191, 36, 0.42)', 'rgba(251, 191, 36, 0.04)', [0.20]
      );
      drawBandCurve(
        (u) => eA * Math.exp(-Math.pow((u - 0.68) / 0.13, 2)),
        '#34d399', 'rgba(52, 211, 153, 0.44)', 'rgba(52, 211, 153, 0.04)', [0.68]
      );
      drawBandCurve(
        (u) => vA * Math.exp(-Math.pow((u - 0.44) / 0.12, 2)),
        '#a855f7', 'rgba(168, 85, 247, 0.36)', 'rgba(168, 85, 247, 0.04)', [0.44]
      );
    } else {
      // Aura Linear Phase EQ: electric cyan low/mid sculpt + warm amber high air shelf
      const cA = 4.2 + this.bass * 3.5;
      const aA = 4.8 + this.high * 3.4;
      drawBandCurve(
        (u) => cA * Math.exp(-Math.pow((u - 0.28) / 0.16, 2)) - 1.8 * Math.exp(-Math.pow((u - 0.56) / 0.12, 2)),
        '#38e2ff', 'rgba(56, 226, 255, 0.36)', 'rgba(56, 226, 255, 0.04)', [0.28, 0.56]
      );
      drawBandCurve(
        (u) => aA / (1 + Math.exp(-(u - 0.72) * 12)),
        '#f5b041', 'rgba(245, 176, 65, 0.36)', 'rgba(245, 176, 65, 0.04)', [0.78]
      );
    }
    ctx.restore();

    // Crisp axis labels outside graph box
    ctx.font = `500 8.5px ${MONO}`;
    ctx.fillStyle = 'rgba(210, 216, 226, 0.55)';
    ctx.textAlign = 'right';
    for (let i = 0; i < dbLabels.length; i++) {
      const fy = gy + (i / (dbLabels.length - 1)) * gh + 3;
      ctx.fillText(dbLabels[i], gx - 5, fy);
    }
    ctx.textAlign = 'center';
    for (let i = 0; i < freqLabels.length; i++) {
      const fx = gx + (i / (freqLabels.length - 1)) * gw;
      ctx.fillText(freqLabels[i], fx, gy + gh + 12);
    }

    // Right-side vertical stereo level meter
    const mx = gx + gw + 10;
    ctx.fillStyle = '#090b0f';
    ctx.beginPath();
    ctx.roundRect(mx, gy, meterW - 6, gh, 4);
    ctx.fill();
    const mGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
    if (variant === 'harmonic') {
      mGrad.addColorStop(0, '#fbbf24');
      mGrad.addColorStop(0.45, '#34d399');
      mGrad.addColorStop(1, '#2563eb');
    } else {
      mGrad.addColorStop(0, '#67e8f9');
      mGrad.addColorStop(0.55, '#0ea5e9');
      mGrad.addColorStop(1, '#1e3a8a');
    }
    const barW = Math.max(4, (meterW - 16) * 0.45);
    const lH = clamp(this.rmsL, 0.14, 0.96) * (gh - 8);
    const rH = clamp(this.rmsR, 0.14, 0.96) * (gh - 8);
    ctx.fillStyle = mGrad;
    ctx.fillRect(mx + 4, gy + gh - 4 - lH, barW, lH);
    ctx.fillRect(mx + 6 + barW, gy + gh - 4 - rH, barW, rH);

    // Bottom minimalist rotary controls strip
    const footY = gy + gh + 20;
    const knobR = clamp(footH * 0.25, 11, 20);
    const knobCy = footY + footH * 0.42;
    const controls = [
      { label: 'LOW', val: 0.45 + this.bass * 0.4, col: variant === 'dual' ? '#f5b041' : '#38e2ff' },
      { label: 'MID', val: 0.50 + this.mid * 0.35, col: variant === 'harmonic' ? '#34d399' : '#38e2ff' },
      { label: 'PRESENCE', val: 0.42 + this.mid * 0.38, col: '#f5b041' },
      { label: 'AIR', val: 0.55 + this.high * 0.38, col: variant === 'harmonic' ? '#a855f7' : '#f5b041' },
    ];
    for (let i = 0; i < controls.length; i++) {
      const c = controls[i];
      const kx = gx + gw * (0.24 + i * 0.18);
      this._drawStudioEncoder(ctx, kx, knobCy, knobR, c.val, c.col, c.label);
    }
  }

  _drawStudioEncoder(ctx, cx, cy, r, val, accent, label) {
    const startA = 0.75 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const ang = startA + clamp(val, 0, 1) * spanA;

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3.5, startA, startA + spanA);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3.5, startA, ang);
    ctx.stroke();

    const g = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, 1, cx, cy, r);
    g.addColorStop(0, '#444a56');
    g.addColorStop(0.65, '#1d2027');
    g.addColorStop(1, '#0b0c10');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r * 0.35, cy + Math.sin(ang) * r * 0.35);
    ctx.lineTo(cx + Math.cos(ang) * r * 0.86, cy + Math.sin(ang) * r * 0.86);
    ctx.stroke();

    if (label) {
      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = 'rgba(220, 224, 232, 0.72)';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 15);
    }
  }

  // ============================================================================
  // 8 & 9. GOLDEN PARTICLE VORTEX & JADE BIOMORPHIC TORUS — 3D Point-Cloud Nebulae
  // ============================================================================
  _renderParticleTorus(ctx, w, h, variant) {
    const isGold = variant === 'gold';
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minD = Math.min(w, h);

    // Rich dark studio void with warm champagne or bioluminescent jade atmospheric halo
    const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.68);
    if (isGold) {
      bg.addColorStop(0, '#2a1e10');
      bg.addColorStop(0.45, '#130e09');
      bg.addColorStop(1, '#060504');
    } else {
      bg.addColorStop(0, '#0d2924');
      bg.addColorStop(0.45, '#071312');
      bg.addColorStop(1, '#030607');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const cloud = isGold ? this._goldCloud : this._jadeCloud;
    const R = minD * (isGold ? 0.255 : 0.245);
    const tubeR = minD * (isGold ? 0.115 : 0.132) * (1 + this.bass * 0.18);
    const rotY = this.time * (isGold ? 0.28 : 0.32);
    const rotX = isGold ? 0.42 + Math.sin(this.time * 0.2) * 0.12 : 0.62 + Math.cos(this.time * 0.24) * 0.14;
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX), sinX = Math.sin(rotX);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Volumetric glowing torus ring mist core beneath crisp thousands-of-grains cloud
    const mistG = ctx.createRadialGradient(cx, cy, R * 0.45, cx, cy, R * 1.62);
    if (isGold) {
      mistG.addColorStop(0.0, 'rgba(0,0,0,0)');
      mistG.addColorStop(0.45, `rgba(232, 168, 72, ${(0.22 + this.energy * 0.12).toFixed(3)})`);
      mistG.addColorStop(0.75, 'rgba(180, 118, 38, 0.08)');
      mistG.addColorStop(1.0, 'rgba(0,0,0,0)');
    } else {
      mistG.addColorStop(0.0, 'rgba(0,0,0,0)');
      mistG.addColorStop(0.45, `rgba(48, 214, 172, ${(0.24 + this.energy * 0.14).toFixed(3)})`);
      mistG.addColorStop(0.75, 'rgba(20, 138, 114, 0.09)');
      mistG.addColorStop(1.0, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = mistG;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.62, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < cloud.length; i++) {
      const p = cloud[i];
      const bVal = this.bands[p.band];
      const swirl = p.u + this.time * (isGold ? 0.16 : 0.22);
      const twist = p.v + (isGold ? swirl * 2.0 : swirl * 3.0) + Math.sin(swirl * 3.0 + this.time) * (isGold ? 0.35 : 0.72);
      const rr = tubeR * (0.58 + p.radialJitter * 0.85 + bVal * 0.46);
      const majorR = R * (1 + Math.sin(swirl * 2.0 + this.time * 0.7) * (isGold ? 0.06 : 0.14));

      const x0 = (majorR + rr * Math.cos(twist)) * Math.cos(swirl);
      const y0 = rr * Math.sin(twist);
      const z0 = (majorR + rr * Math.cos(twist)) * Math.sin(swirl);

      // 3D rotation
      const x1 = x0 * cosY - z0 * sinY;
      const z1 = x0 * sinY + z0 * cosY;
      const y2 = y0 * cosX - z1 * sinX;
      const z2 = y0 * sinX + z1 * cosX;

      const persp = minD * 1.45 / (minD * 1.45 - z2);
      const sx = cx + x1 * persp;
      const sy = cy + y2 * persp;
      const depth = clamp((z2 + R * 1.6) / (R * 3.2), 0.22, 1);
      const alpha = clamp(p.bright * depth * (0.68 + bVal * 0.55), 0.18, 0.96);
      const sz = p.size * persp * (0.85 + depth * 0.75);

      if (isGold) {
        ctx.fillStyle = p.bright > 0.72
          ? `rgba(255, 242, 202, ${alpha.toFixed(3)})`
          : `rgba(238, 184, 96, ${alpha.toFixed(3)})`;
      } else {
        ctx.fillStyle = p.bright > 0.72
          ? `rgba(196, 255, 236, ${alpha.toFixed(3)})`
          : `rgba(56, 218, 178, ${alpha.toFixed(3)})`;
      }
      ctx.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  // ============================================================================
  // 13. ANALOG WARMTH SATURATION — Minimalist Macro Obsidian Knob + Molten Halo
  // ============================================================================
  _renderAnalogWarmth(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minD = Math.min(w, h);
    const r = minD * 0.255;

    // Dark brushed studio metal faceplate
    const bg = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, Math.max(w, h) * 0.68);
    bg.addColorStop(0, '#22140c');
    bg.addColorStop(0.42, '#100c0a');
    bg.addColorStop(1, '#050506');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Molten amber-orange thermal halo blooming behind the knob
    const sat = clamp(0.45 + this.bass * 0.35 + this.energy * 0.32, 0.3, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 2.15);
    glow.addColorStop(0.00, `rgba(255, 138, 36, ${(0.58 * sat).toFixed(3)})`);
    glow.addColorStop(0.32, `rgba(220, 82, 18, ${(0.28 * sat).toFixed(3)})`);
    glow.addColorStop(0.75, 'rgba(92, 24, 6, 0.08)');
    glow.addColorStop(1.00, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Calibrated radial warmth scale ticks
    const startA = 0.75 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const curA = startA + sat * spanA;
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const a = startA + u * spanA;
      const lit = u <= sat;
      const r0 = r * 1.18;
      const r1 = r * (i % 4 === 0 ? 1.32 : 1.25);
      ctx.strokeStyle = lit ? 'rgba(255, 168, 72, 0.92)' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = i % 4 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Glowing molten ring right around the bezel
    ctx.save();
    ctx.shadowColor = '#ff7b1c';
    ctx.shadowBlur = 18 * sat;
    ctx.strokeStyle = '#ff9a3d';
    ctx.lineWidth = Math.max(3, r * 0.048);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.07, startA, curA);
    ctx.stroke();
    ctx.restore();

    // Machined obsidian knurled saturation knob
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.08, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    const knG = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.06, cx, cy, r);
    knG.addColorStop(0, '#4a4e57');
    knG.addColorStop(0.45, '#1d1f25');
    knG.addColorStop(0.85, '#0e1014');
    knG.addColorStop(1, '#07080a');
    ctx.fillStyle = knG;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Inner chamfered bevel ring
    ctx.strokeStyle = 'rgba(255, 180, 108, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
    ctx.stroke();

    // Glowing amber pointer notch
    ctx.save();
    ctx.shadowColor = '#ff8c2e';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = '#ffd08a';
    ctx.lineWidth = Math.max(3, r * 0.055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(curA) * r * 0.42, cy + Math.sin(curA) * r * 0.42);
    ctx.lineTo(cx + Math.cos(curA) * r * 0.86, cy + Math.sin(curA) * r * 0.86);
    ctx.stroke();
    ctx.restore();

    ctx.font = `600 ${Math.max(10, Math.round(minD * 0.024))}px ${MONO}`;
    ctx.fillStyle = 'rgba(245, 206, 162, 0.76)';
    ctx.textAlign = 'center';
    ctx.fillText(`ANALOG WARMTH · +${(sat * 12).toFixed(1)} dB DRIVE`, cx, cy + r * 1.58);
  }

  // ============================================================================
  // 14. FLUX STEREO WIDENER — Luminous Volumetric Cyan Butterfly Stereo Field
  // ============================================================================
  _renderFluxWidener(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minD = Math.min(w, h);
    const maxR = Math.min(w * 0.43, h * 0.41);

    const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.65);
    bg.addColorStop(0, '#0d1828');
    bg.addColorStop(0.55, '#070b12');
    bg.addColorStop(1, '#04060a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle concentric polar calibration rings & crosshairs
    ctx.strokeStyle = 'rgba(130, 195, 255, 0.12)';
    ctx.lineWidth = 1;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (maxR * k) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - maxR * 1.1, cy); ctx.lineTo(cx + maxR * 1.1, cy);
    ctx.moveTo(cx, cy - maxR * 1.05); ctx.lineTo(cx, cy + maxR * 1.05);
    ctx.stroke();

    // Volumetric symmetric cyan/periwinkle butterfly wings radiating left & right
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spread = 0.52 + this.stereoWidth * 0.42;
    const layers = 28;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < layers; i++) {
        const t = (i / (layers - 1)) * 2 - 1; // -1..+1
        const bVal = this.bands[Math.abs(Math.round(t * 14)) + 4];
        const ang = (side === 1 ? 0 : Math.PI) + t * spread;
        const len = maxR * (0.58 + (1 - Math.abs(t) * 0.32) * 0.36 + bVal * 0.16);
        const x1 = cx + Math.cos(ang) * len;
        const y1 = cy + Math.sin(ang) * len;

        const lg = ctx.createLinearGradient(cx, cy, x1, y1);
        lg.addColorStop(0.0, 'rgba(232, 250, 255, 0.45)');
        lg.addColorStop(0.45, i % 3 === 0 ? 'rgba(112, 168, 255, 0.28)' : 'rgba(56, 214, 255, 0.32)');
        lg.addColorStop(1.0, 'rgba(38, 122, 235, 0.02)');
        ctx.strokeStyle = lg;
        ctx.lineWidth = 3.2 - Math.abs(t) * 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }

      // Translucent butterfly wing hull fill
      const wingG = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR);
      wingG.addColorStop(0, 'rgba(205, 244, 255, 0.42)');
      wingG.addColorStop(0.55, 'rgba(72, 182, 255, 0.22)');
      wingG.addColorStop(1, 'rgba(64, 118, 240, 0.04)');
      ctx.fillStyle = wingG;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR * (0.86 + this.energy * 0.12), (side === 1 ? -spread : Math.PI - spread), (side === 1 ? spread : Math.PI + spread));
      ctx.closePath();
      ctx.fill();
    }

    // Blazing white acoustic center core
    const coreG = ctx.createRadialGradient(cx, cy, 1, cx, cy, minD * 0.14);
    coreG.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    coreG.addColorStop(0.3, 'rgba(130, 230, 255, 0.58)');
    coreG.addColorStop(1, 'rgba(56, 160, 255, 0)');
    ctx.fillStyle = coreG;
    ctx.beginPath();
    ctx.arc(cx, cy, minD * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle polar L / R labels
    ctx.font = `600 10px ${MONO}`;
    ctx.fillStyle = 'rgba(186, 224, 255, 0.56)';
    ctx.textAlign = 'center';
    ctx.fillText('L', cx - maxR * 1.06, cy + 4);
    ctx.fillText('R', cx + maxR * 1.06, cy + 4);
  }

  // ============================================================================
  // 15. PRECISION COMPRESSOR MKII — Dual GR Meters + Scrolling Dynamics Graph
  // ============================================================================
  _renderPrecisionComp(ctx, w, h) {
    ctx.fillStyle = '#090a0d';
    ctx.fillRect(0, 0, w, h);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.72, padX: 0.06, padY: 0.08 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 12);

    const bodyG = ctx.createLinearGradient(rx, ry, rx, ry + rh);
    bodyG.addColorStop(0, '#1e2128');
    bodyG.addColorStop(1, '#101216');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const tbH = Math.max(24, rh * 0.085);
    ctx.font = `600 ${Math.max(10, Math.round(tbH * 0.44))}px ${SANS}`;
    ctx.fillStyle = '#e5e7eb';
    ctx.textAlign = 'center';
    ctx.fillText('Precision Compressor MKII · Studio Mastering Dynamics', rx + rw * 0.5, ry + tbH * 0.65);

    const sideW = Math.max(40, rw * 0.09);
    const footH = Math.max(66, rh * 0.25);
    const topY = ry + tbH + 10;
    const midH = rh - tbH - footH - 22;

    // Left Input Meter & Right Output/GR Meter bays
    const drawSideMeter = (mx, val, col, lbl) => {
      ctx.fillStyle = '#090b0f';
      ctx.beginPath();
      ctx.roundRect(mx, topY, sideW - 10, midH, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.stroke();
      const bh = clamp(val, 0.1, 0.96) * (midH - 28);
      ctx.fillStyle = col;
      ctx.fillRect(mx + 10, topY + midH - 20 - bh, sideW - 30, bh);
      ctx.font = `600 8px ${MONO}`;
      ctx.fillStyle = 'rgba(220,226,236,0.65)';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, mx + (sideW - 10) * 0.5, topY + midH - 6);
    };
    drawSideMeter(rx + 14, this.rmsL, '#38bdf8', 'IN');
    drawSideMeter(rx + rw - sideW - 4, this.rmsR, '#60a5fa', 'OUT');

    // Central scrolling silver-white waveform + real-time gain-reduction ceiling trace
    const gx = rx + sideW + 14;
    const gw = rw - sideW * 2 - 28;
    ctx.save();
    ctx.fillStyle = '#080a0e';
    ctx.beginPath();
    ctx.roundRect(gx, topY, gw, midH, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.stroke();
    ctx.clip();

    // Threshold line
    const threshY = topY + midH * 0.42;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(gx, threshY);
    ctx.lineTo(gx + gw, threshY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Filled silver-grey waveform history
    const n = this.compHistory.length;
    ctx.beginPath();
    ctx.moveTo(gx, topY + midH);
    for (let i = 0; i < n; i++) {
      const x = gx + (i / (n - 1)) * gw;
      const y = topY + midH - this.compHistory[i] * midH * 0.86;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(gx + gw, topY + midH);
    ctx.closePath();
    const wG = ctx.createLinearGradient(0, topY, 0, topY + midH);
    wG.addColorStop(0, 'rgba(226, 232, 240, 0.58)');
    wG.addColorStop(1, 'rgba(100, 116, 139, 0.14)');
    ctx.fillStyle = wG;
    ctx.fill();

    // Gain-reduction trace dropping from ceiling in crisp cyan/amber
    ctx.beginPath();
    ctx.moveTo(gx, topY);
    for (let i = 0; i < n; i++) {
      const x = gx + (i / (n - 1)) * gw;
      const y = topY + this.grHistory[i] * midH * 0.52;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(gx + gw, topY);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = gx + (i / (n - 1)) * gw;
      const y = topY + this.grHistory[i] * midH * 0.52;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    // 5 rotary dynamics controls along bottom
    const knobY = topY + midH + footH * 0.46;
    const kr = clamp(footH * 0.24, 11, 20);
    const knLabs = [
      ['THRESH', 0.48, '#38bdf8'],
      ['RATIO', 0.38, '#94a3b8'],
      ['ATTACK', 0.30 + this.high * 0.2, '#94a3b8'],
      ['RELEASE', 0.52 + this.mid * 0.2, '#94a3b8'],
      ['MAKEUP', 0.58 + this.energy * 0.25, '#f5b041'],
    ];
    for (let i = 0; i < knLabs.length; i++) {
      const [lbl, val, col] = knLabs[i];
      this._drawStudioEncoder(ctx, gx + gw * ((i + 0.5) / knLabs.length), knobY, kr, val, col, lbl);
    }
  }

  // ============================================================================
  // 16. REFLECT ALGORITHMIC REVERB — Pearlescent Indigo-Lavender Optical Ripples
  // ============================================================================
  _renderReflectReverb(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minD = Math.min(w, h);
    const maxR = minD * 0.42;

    const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.65);
    bg.addColorStop(0, '#1a1c34');
    bg.addColorStop(0.45, '#0b0c16');
    bg.addColorStop(1, '#05060a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Expanding concentric algorithmic reflection halo rings
    const rings = 9;
    for (let i = 0; i < rings; i++) {
      const phase = ((i / rings) + this.time * 0.14) % 1;
      const rad = minD * 0.06 + Math.pow(phase, 1.15) * maxR;
      const fade = Math.sin(phase * Math.PI);
      const bVal = this.bands[(i * 3 + 2) % 32];
      const lw = 1.5 + (1 - phase) * 5.5 + bVal * 3.0;
      ctx.strokeStyle = `rgba(168, 178, 255, ${(fade * (0.24 + bVal * 0.35)).toFixed(3)})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Luminous glass optical orb core
    const orbR = minD * (0.145 + this.bass * 0.025);
    const orbG = ctx.createRadialGradient(cx - orbR * 0.22, cy - orbR * 0.22, orbR * 0.05, cx, cy, orbR);
    orbG.addColorStop(0.00, 'rgba(248, 250, 255, 0.96)');
    orbG.addColorStop(0.32, 'rgba(176, 186, 255, 0.68)');
    orbG.addColorStop(0.72, 'rgba(84, 96, 198, 0.28)');
    orbG.addColorStop(1.00, 'rgba(38, 44, 112, 0)');
    ctx.fillStyle = orbG;
    ctx.beginPath();
    ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
    ctx.fill();

    // Inner glass specular lens arc
    ctx.strokeStyle = 'rgba(238, 244, 255, 0.72)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, orbR * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ============================================================================
  // 17. EQUINOX LINEAR PHASER — Silky Glowing Teal-Cyan Smooth Harmonic Phase Curve
  // ============================================================================
  _renderEquinoxPhaser(ctx, w, h) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#070a0d');
    bg.addColorStop(1, '#04070a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle studio baseline
    const midY = h * 0.56;
    ctx.strokeStyle = 'rgba(94, 224, 232, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    const evalY = (u) => {
      const phase = this.time * 1.45;
      const env = Math.sin(u * Math.PI);
      const y1 = Math.sin(u * Math.PI * 2.5 - phase) * (0.24 + this.bass * 0.14);
      const y2 = Math.sin(u * Math.PI * 5.0 + phase * 0.7) * (0.07 + this.mid * 0.08);
      return midY - (y1 + y2) * h * (0.65 + env * 0.35);
    };

    // Translucent luminous teal under-fill
    ctx.beginPath();
    ctx.moveTo(0, midY);
    for (let i = 0; i <= 128; i++) {
      const u = i / 128;
      ctx.lineTo(u * w, evalY(u));
    }
    ctx.lineTo(w, midY);
    ctx.closePath();
    const fillG = ctx.createLinearGradient(0, h * 0.16, 0, h * 0.88);
    fillG.addColorStop(0, 'rgba(62, 228, 228, 0.36)');
    fillG.addColorStop(0.5, 'rgba(32, 168, 178, 0.16)');
    fillG.addColorStop(1, 'rgba(18, 92, 108, 0.03)');
    ctx.fillStyle = fillG;
    ctx.fill();

    // Multi-pass crisp cyan-teal curve stroke
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [lw, col] of [
      [12, 'rgba(42, 212, 218, 0.18)'],
      [4.5, 'rgba(84, 236, 238, 0.62)'],
      [1.8, 'rgba(220, 255, 255, 0.96)'],
    ]) {
      ctx.beginPath();
      for (let i = 0; i <= 128; i++) {
        const u = i / 128;
        const x = u * w;
        const y = evalY(u);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.restore();
  }

  // ============================================================================
  // 18. VELVET TUBE SATURATOR — Dramatic Darkroom Macro Single Glowing Tube Filament
  // ============================================================================
  _renderVelvetTube(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.52;
    const minD = Math.min(w, h);
    const heat = clamp(0.62 + this.bass * 0.25 + this.energy * 0.22, 0.45, 1);

    // Rich umber darkroom backdrop
    const bg = ctx.createRadialGradient(cx, cy, minD * 0.04, cx, cy, Math.max(w, h) * 0.64);
    bg.addColorStop(0.00, `rgba(184, 62, 12, ${(0.56 * heat).toFixed(3)})`);
    bg.addColorStop(0.32, `rgba(88, 24, 6, ${(0.42 * heat).toFixed(3)})`);
    bg.addColorStop(0.68, '#130704');
    bg.addColorStop(1.00, '#060302');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Tall borosilicate vacuum glass silhouette
    const tw = minD * 0.26;
    const th = minD * 0.72;
    const tx = cx - tw * 0.5;
    const ty = cy - th * 0.48;
    const domeR = tw * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tx, ty + th);
    ctx.lineTo(tx, ty + domeR);
    ctx.arc(cx, ty + domeR, domeR, Math.PI, 0);
    ctx.lineTo(tx + tw, ty + th);
    ctx.closePath();
    ctx.fillStyle = 'rgba(24, 10, 4, 0.52)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 198, 138, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Vertical twin support anode posts
    ctx.strokeStyle = 'rgba(255, 162, 84, 0.42)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx - tw * 0.23, ty + domeR * 0.9);
    ctx.lineTo(cx - tw * 0.23, ty + th * 0.92);
    ctx.moveTo(cx + tw * 0.23, ty + domeR * 0.9);
    ctx.lineTo(cx + tw * 0.23, ty + th * 0.92);
    ctx.stroke();

    // Blazing horizontal coiled tungsten heater ladder rungs (1:1 Velvet Tube look!)
    ctx.globalCompositeOperation = 'lighter';
    const rungs = 16;
    const rTop = ty + th * 0.22;
    const rBot = ty + th * 0.78;
    for (let i = 0; i < rungs; i++) {
      const u = i / (rungs - 1);
      const y = rTop + u * (rBot - rTop);
      const bVal = this.bands[(i * 2) % 32];
      const glow = clamp(0.62 + bVal * 0.45, 0.45, 1);
      const rw = tw * 0.42;

      ctx.strokeStyle = `rgba(255, 104, 18, ${(0.45 * glow).toFixed(3)})`;
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(cx - rw * 0.5, y);
      ctx.lineTo(cx + rw * 0.5, y);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 224, 148, ${(0.95 * glow).toFixed(3)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cx - rw * 0.5, y);
      ctx.lineTo(cx + rw * 0.5, y);
      ctx.stroke();
    }

    // Center incandescent cathode core glow
    const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, tw * 1.15);
    core.addColorStop(0.0, `rgba(255, 236, 178, ${(0.52 * heat).toFixed(3)})`);
    core.addColorStop(0.35, `rgba(255, 118, 22, ${(0.38 * heat).toFixed(3)})`);
    core.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, tw * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // Specular curved glass highlight along left rim
    ctx.strokeStyle = 'rgba(255, 235, 212, 0.38)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(tx + tw * 0.14, ty + domeR * 1.1);
    ctx.lineTo(tx + tw * 0.14, ty + th * 0.86);
    ctx.stroke();
    ctx.restore();
  }

  // ============================================================================
  // 19. CORE DYNAMIC COMP — High-Contrast Mirrored Studio Master Waveform
  // ============================================================================
  _renderCoreComp(ctx, w, h) {
    ctx.fillStyle = '#090a0d';
    ctx.fillRect(0, 0, w, h);

    const midY = h * 0.5;
    // Subtle calibrated horizontal grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (const frac of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      ctx.beginPath();
      ctx.moveTo(0, h * frac);
      ctx.lineTo(w, h * frac);
      ctx.stroke();
    }

    const bars = 128;
    const step = w / bars;
    const maxAmp = h * 0.42;

    // Layer 1: Darker slate uncompressed peak envelope silhouette
    for (let i = 0; i < bars; i++) {
      const u = i / (bars - 1);
      const bVal = this.bands[Math.floor(u * 31)];
      const raw = clamp(Math.abs(this.waveBuf[i]) * 1.25 + bVal * 0.48, 0.04, 1);
      const bh = raw * maxAmp;
      ctx.fillStyle = 'rgba(130, 140, 156, 0.36)';
      ctx.fillRect(i * step, midY - bh, Math.max(1.5, step - 1), bh * 2);
    }

    // Layer 2: Crisp high-contrast silver-white compressed master transient core
    for (let i = 0; i < bars; i++) {
      const u = i / (bars - 1);
      const bVal = this.bands[Math.floor(u * 31)];
      const raw = clamp(Math.abs(this.waveBuf[i]) * 1.05 + bVal * 0.32, 0.03, 0.82);
      const comp = raw > 0.48 ? 0.48 + (raw - 0.48) * 0.35 : raw;
      const bh = comp * maxAmp;
      ctx.fillStyle = 'rgba(238, 242, 248, 0.92)';
      ctx.fillRect(i * step + 0.5, midY - bh, Math.max(1, step - 2), bh * 2);
    }

    // Razor-sharp center zero-crossing line
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();
  }

  // ============================================================================
  // 20. STEREO WIDENER PRO — Calibrated 90° Polar Goniometer Radar Fan
  // ============================================================================
  _renderStereoPro(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.80;
    const r = Math.min(w * 0.42, h * 0.66);

    const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0d1520');
    bg.addColorStop(0.55, '#080b10');
    bg.addColorStop(1, '#05070a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const aMin = -Math.PI * 0.76;
    const aMax = -Math.PI * 0.24;

    // Calibrated polar radar grid arcs & spokes
    ctx.strokeStyle = 'rgba(148, 200, 240, 0.16)';
    ctx.lineWidth = 1;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (r * k) / 4, aMin, aMax);
      ctx.stroke();
    }
    for (let s = 0; s <= 4; s++) {
      const a = lerp(aMin, aMax, s / 4);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }

    // Luminous glowing cyan 90° acoustic phase-field fan expanding dynamically with stereo width
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halfSpan = (aMax - aMin) * 0.5 * clamp(0.45 + this.stereoWidth * 0.52, 0.38, 0.98);
    const fanG = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    fanG.addColorStop(0.00, 'rgba(220, 250, 255, 0.82)');
    fanG.addColorStop(0.45, 'rgba(72, 202, 245, 0.36)');
    fanG.addColorStop(1.00, 'rgba(32, 132, 210, 0.06)');
    ctx.fillStyle = fanG;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      const a = -Math.PI * 0.5 + (u * 2 - 1) * halfSpan;
      const rad = r * (0.62 + this.bands[i % 32] * 0.36);
      ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();

    // Fine glowing polar telemetry rays inside the fan
    for (let i = 0; i < 24; i++) {
      const u = i / 23;
      const a = -Math.PI * 0.5 + (u * 2 - 1) * halfSpan;
      const rad = r * (0.55 + this.bands[(i + 4) % 32] * 0.42);
      ctx.strokeStyle = 'rgba(130, 232, 255, 0.34)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      ctx.stroke();
    }
    ctx.restore();

    // Crisp perimeter calibration labels
    ctx.font = `600 10px ${MONO}`;
    ctx.fillStyle = 'rgba(186, 216, 242, 0.62)';
    ctx.textAlign = 'center';
    ctx.fillText('L', cx + Math.cos(aMin) * (r + 16), cy + Math.sin(aMin) * (r + 16));
    ctx.fillText('M', cx, cy - r - 12);
    ctx.fillText('R', cx + Math.cos(aMax) * (r + 16), cy + Math.sin(aMax) * (r + 16));
  }
}
