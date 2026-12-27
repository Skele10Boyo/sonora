// Sonora — Flagship Photorealistic Hi-Fi Reference Decks Suite
// Calibrated silkscreened analog VU / Watt meters with needle parallax shadows,
// glass vacuum tubes with glowing cathodes & getter domes, machined NAB tape reels
// with wound oxide tape packs, iridescent Bang & Olufsen optical CDs, and knurled controls.

import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import {
  drawSonyLogo, drawSonyEsBadge, drawHardwareEmblem,
  drawMachinedChassis, drawOpticalGlassOverlay,
  computeAdaptiveDeckRect, drawChassisShadow, getSurfacePattern,
} from './brand-emblems.js';
import { deckPlateCache, resolveCanvasDpr, ambientVariantKey } from './deck-plate-cache.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const VU_SCALE_MARKS = [
  { t: 0.00, txt: '-20' },
  { t: 0.20, txt: '-10' },
  { t: 0.36, txt: '-7' },
  { t: 0.50, txt: '-5' },
  { t: 0.65, txt: '-3' },
  { t: 0.78, txt: '0' },
  { t: 0.90, txt: '+2' },
  { t: 1.00, txt: '+3' },
];

const HIFI_SPECS = {
  'hifi8-sony-es':   { finish: 'champagne', brand: 'SONY',        sub: 'TA-N9000ES CHAMPAGNE MONOBLOCK' },
  'hifi8-mcintosh':  { finish: 'obsidian',  brand: 'McIntosh',    sub: 'MA12000 HYBRID INTEGRATED · 350W' },
  'hifi8-accuphase': { finish: 'champagne', brand: 'Accuphase',   sub: 'E-800 PURE CLASS-A REFERENCE' },
  'hifi8-nagra':     { finish: 'silver',    brand: 'NAGRA IV-S',  sub: 'SWISS MODULOMETER FIELD DECK' },
  'hifi8-studer':    { finish: 'obsidian',  brand: 'STUDER A800', sub: '8-CHANNEL MASTERING METER BRIDGE' },
  'hifi8-beosound':  { finish: 'silver',    brand: 'B&O 9000',    sub: 'BEOSOUND VERTICAL 6-CD GLASS' },
  'hifi8-revox':     { finish: 'obsidian',  brand: 'REVOX B77',   sub: 'MKII NEXTEL STUDIO RECORDER' },
  'hifi8-luxman':    { finish: 'silver',    brand: 'LUXMAN',      sub: 'M-10X 300B TRIODE REFERENCE' },
  'hifi8-braun':     { finish: 'obsidian',  brand: 'BRAUN',       sub: 'ATELIER DIETER RAMS HI-FI' },
  'hifi8-technics':  { finish: 'obsidian',  brand: 'Technics',    sub: 'SE-A3MK2 PANORAMIC POWER AMP' },
};

const HIFI_CACHED_MODES = new Set([
  'hifi8-sony-es',
  'hifi8-mcintosh',
  'hifi8-accuphase',
  'hifi8-nagra',
  'hifi8-technics',
]);

function createOffscreenSprite(w, h) {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }
  } catch { /* headless Node fallback */ }
  return null;
}

export class PhotorealHifiSuite {
  constructor() {
    this.time = 0;
    this.vuL = 0;
    this.vuR = 0;
    this.vuPkL = 0;
    this.vuPkR = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.bands = new Float32Array(24);
    this.peaks = new Float32Array(24);
    this.reelAngle = 0;
    this.cdCarriage = 0;
    this._plateIds = new Set();
    this._dynGradCache = new Map();
    this._dynGradCtx = null;
    this._tubeSprites = new Map();

    // Interactive faceplate state & zero-allocation hit-region pool (used by hifi8-sony-es)
    this.showControls = true;
    this.dspState = null;
    this.volume = 0.85;
    this._curSoundfield = 'off';
    this._curMasterBypass = false;
    this._curEqBypass = false;
    this._curDbfb = false;
    this._curSfMix = 0.36;
    this._scale = 1;
    this._offX = 0;
    this._offY = 0;
    this.hits = Array.from({ length: 32 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minY: 0, maxY: 0, label: '',
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
    this.onAction = null;
  }

  setDspState(state) {
    this.dspState = state || null;
  }

  setShowControls(on) {
    this.showControls = !!on;
    if (!this.showControls) {
      this.hitCount = 0;
      this.hoverIdx = -1;
      this.dragHitIdx = -1;
    }
  }

  _toDeckX(px) { return (px - this._offX) / (this._scale || 1); }
  _toDeckY(py) { return (py - this._offY) / (this._scale || 1); }

  _addHit(x, y, w, h, action, param = 0, minY = 0, maxY = 0, label = '') {
    if (!this.showControls || this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const slot = this.hits[idx];
    slot.x = x; slot.y = y; slot.w = w; slot.h = h;
    slot.action = action; slot.param = param;
    slot.minY = minY; slot.maxY = maxY;
    slot.label = label || '';
    return idx;
  }

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  getHitRegionsCss() {
    const out = [];
    const s = this._scale || 1;
    const ox = this._offX || 0;
    const oy = this._offY || 0;
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i];
      if (!h.action) continue;
      out.push({
        action: h.action,
        param: h.param,
        label: h.label || '',
        cssX: ox + h.x * s,
        cssY: oy + h.y * s,
        cssW: h.w * s,
        cssH: h.h * s,
      });
    }
    return out;
  }

  handlePointerMove(px, py) {
    if (!this.showControls) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      const u = Math.max(0, Math.min(1, 1 - (dy - h.y) / Math.max(1, h.h)));
      if (h.action === 'volKnob') {
        this.volume = u;
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'sfMixKnob') {
        this._curSfMix = u * 0.85;
        this.onAction?.('setSfMix', u * 0.85);
        return true;
      }
    }
    this.hoverIdx = this._findHit(dx, dy);
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    if (!this.showControls) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    this.hoverIdx = idx;

    if (h.action === 'volKnob' || h.action === 'sfMixKnob') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }

    if (h.action === 'soundfield' || h.action === 'setSoundfield') {
      const target = String(h.param || 'hall');
      const cur = this._curSoundfield === 'plate' ? 'studio' : this._curSoundfield;
      const next = cur === target ? 'off' : target;
      this._curSoundfield = next;
      this.onAction?.('setSoundfield', next);
      return true;
    }

    this.onAction?.(h.action, h.param);
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    if (this._vuBulbCache) this._vuBulbCache.clear();
    this._dynGradCache.clear();
    this._dynGradCtx = null;
    this._tubeSprites.clear();
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19000, attack: 68, release: 24, peakFall: 0.78,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const lTgt = stats.active ? Math.min(1, Math.pow(data?.rmsL ?? data?.rmsLin ?? 0, 0.52) * 1.6 + stats.bass * 0.25) : 0;
    const rTgt = stats.active ? Math.min(1, Math.pow(data?.rmsR ?? data?.rmsLin ?? 0, 0.52) * 1.6 + stats.mid * 0.25) : 0;
    const att = 1 - Math.exp(-safeDt * 56);
    const rel = 1 - Math.exp(-safeDt * 22);
    this.vuL += (lTgt - this.vuL) * (lTgt > this.vuL ? att : rel);
    this.vuR += (rTgt - this.vuR) * (rTgt > this.vuR ? att : rel);
    this.vuPkL = stats.active ? Math.max(this.vuL, this.vuPkL - safeDt * 0.72) : this.vuPkL * Math.exp(-safeDt * 24);
    this.vuPkR = stats.active ? Math.max(this.vuR, this.vuPkR - safeDt * 0.72) : this.vuPkR * Math.exp(-safeDt * 24);

    this.reelAngle += safeDt * (stats.active ? (0.65 + this.energy * 2.6) : 0.14);
    this.cdCarriage = 0.5 + 0.5 * Math.sin(this.time * (stats.active ? 0.55 + this.energy * 0.7 : 0.25));
  }

  _drawKnob(ctx, cx, cy, r, angle = -0.6, isLight = false) {
    ctx.save();
    // 1. Calibrated hairline index ticks around larger controls
    if (r >= 16) {
      const startA = -1.25 * Math.PI;
      const spanA = 1.5 * Math.PI;
      ctx.strokeStyle = isLight ? 'rgba(30, 36, 44, 0.36)' : 'rgba(218, 226, 240, 0.34)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let t = 0; t <= 10; t++) {
        const a = startA + (t / 10) * spanA;
        const r0 = r + 3.2;
        const r1 = r + (t % 2 === 0 ? 6.2 : 4.6);
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      }
      ctx.stroke();
    }

    // 2. Multi-stage directional 45° cast drop shadow (ambient penumbra + crisp contact shadow)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath(); ctx.arc(cx + r * 0.16, cy + r * 0.22, r * 1.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.beginPath(); ctx.arc(cx + r * 0.08, cy + r * 0.13, r * 1.03, 0, Math.PI * 2); ctx.fill();

    // 3. Recessed chassis well collar
    ctx.fillStyle = isLight ? '#5c554a' : '#05070a';
    ctx.beginPath(); ctx.arc(cx, cy, r + 1.6, 0, Math.PI * 2); ctx.fill();

    // 4. Outer cylindrical machined skirt + fine directional knurling flutes
    const skirtG = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    if (isLight) {
      skirtG.addColorStop(0, '#ebe4d6');
      skirtG.addColorStop(0.5, '#9d9484');
      skirtG.addColorStop(1, '#4a453c');
    } else {
      skirtG.addColorStop(0, '#414956');
      skirtG.addColorStop(0.5, '#191d24');
      skirtG.addColorStop(1, '#06080b');
    }
    ctx.fillStyle = skirtG;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    const flutes = Math.max(20, Math.round(r * 1.25));
    const knIn = r * 0.84, knOut = r - 0.35;
    ctx.lineWidth = 0.95;
    ctx.strokeStyle = isLight ? 'rgba(255, 252, 244, 0.42)' : 'rgba(255, 255, 255, 0.17)';
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.82) >= 0) {
        ctx.moveTo(cx + Math.cos(fa) * knIn, cy + Math.sin(fa) * knIn);
        ctx.lineTo(cx + Math.cos(fa) * knOut, cy + Math.sin(fa) * knOut);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = isLight ? 'rgba(30, 26, 20, 0.22)' : 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.82) < 0) {
        ctx.moveTo(cx + Math.cos(fa) * knIn, cy + Math.sin(fa) * knIn);
        ctx.lineTo(cx + Math.cos(fa) * knOut, cy + Math.sin(fa) * knOut);
      }
    }
    ctx.stroke();

    // 5. Polished 45° metallic chamfer ring
    const faceR = r * 0.82;
    const chamG = ctx.createLinearGradient(cx - faceR, cy - faceR, cx + faceR, cy + faceR);
    if (isLight) {
      chamG.addColorStop(0, '#ffffff');
      chamG.addColorStop(0.5, '#c2b9a8');
      chamG.addColorStop(1, '#686054');
    } else {
      chamG.addColorStop(0, '#727c8f');
      chamG.addColorStop(0.5, '#2b313c');
      chamG.addColorStop(1, '#0b0d12');
    }
    ctx.strokeStyle = chamG;
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.beginPath(); ctx.arc(cx, cy, faceR, 0, Math.PI * 2); ctx.stroke();

    // 6. Spun-aluminum / satin-anodized top face with directional dome light + concentric lathe turning rings
    const capG = ctx.createRadialGradient(cx - faceR * 0.34, cy - faceR * 0.34, faceR * 0.06, cx, cy, faceR);
    if (isLight) {
      capG.addColorStop(0, '#fcfaf4');
      capG.addColorStop(0.55, '#d6cebe');
      capG.addColorStop(1, '#8c8475');
    } else {
      capG.addColorStop(0, '#495261');
      capG.addColorStop(0.52, '#21262f');
      capG.addColorStop(1, '#0d1016');
    }
    ctx.fillStyle = capG;
    ctx.beginPath(); ctx.arc(cx, cy, faceR * 0.94, 0, Math.PI * 2); ctx.fill();

    // Fine concentric lathe-turned micro-grooves
    ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 0.6;
    for (let ring = 0.32; ring <= 0.78; ring += 0.22) {
      ctx.beginPath(); ctx.arc(cx, cy, faceR * ring, 0, Math.PI * 2); ctx.stroke();
    }

    // Specular upper-left rim arc catchlight
    ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.0;
    ctx.beginPath(); ctx.arc(cx, cy, faceR * 0.92, -Math.PI * 0.92, -Math.PI * 0.18); ctx.stroke();

    // 7. Recessed engraved pointer groove + crisp indicator inlay
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const px0 = cx + ca * (faceR * 0.26), py0 = cy + sa * (faceR * 0.26);
    const px1 = cx + ca * (faceR * 0.88), py1 = cy + sa * (faceR * 0.88);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = Math.max(2.6, r * 0.14);
    ctx.beginPath(); ctx.moveTo(px0 + 0.6, py0 + 0.8); ctx.lineTo(px1 + 0.6, py1 + 0.8); ctx.stroke();

    ctx.strokeStyle = isLight ? '#18202c' : '#f8fafc';
    ctx.lineWidth = Math.max(1.8, r * 0.09);
    ctx.beginPath(); ctx.moveTo(px0, py0); ctx.lineTo(px1, py1); ctx.stroke();
    ctx.restore();
  }

  _drawVacuumTube(ctx, cx, cy, wT, hT, glowRgb, energy) {
    ctx.save();
    const rx = cx - wT * 0.5, ry = cy - hT * 0.5;
    // Recessed dark glass tube window socket
    ctx.fillStyle = '#06080c';
    ctx.beginPath(); ctx.roundRect(rx - 4, ry - 4, wT + 8, hT + 8, 6); ctx.fill();

    // Warm filament / McIntosh emerald under-glow
    const glow = ctx.createRadialGradient(cx, cy + hT * 0.08, 2, cx, cy + hT * 0.08, wT * 1.1);
    glow.addColorStop(0, `rgba(${glowRgb}, ${(0.72 + energy * 0.28).toFixed(3)})`);
    glow.addColorStop(0.55, `rgba(${glowRgb}, ${(0.22 + energy * 0.24).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, wT * 1.05, 0, Math.PI * 2); ctx.fill();

    // Glass vacuum envelope silhouette
    ctx.beginPath();
    ctx.roundRect(rx + 2, ry + 2, wT - 4, hT - 6, [wT * 0.42, wT * 0.42, 3, 3]);
    ctx.fillStyle = 'rgba(210, 225, 240, 0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Silvered barium getter dome at top of tube
    ctx.fillStyle = 'rgba(180, 192, 208, 0.38)';
    ctx.beginPath();
    ctx.arc(cx, ry + wT * 0.36, wT * 0.34, Math.PI, 0);
    ctx.fill();

    // Internal dark metallic anode box + incandescent filament core
    ctx.fillStyle = '#1f242c';
    ctx.fillRect(cx - wT * 0.22, cy - hT * 0.16, wT * 0.44, hT * 0.42);
    ctx.fillStyle = `rgba(${glowRgb}, ${(0.85 + energy * 0.15).toFixed(3)})`;
    ctx.fillRect(cx - 1.6, cy - hT * 0.14, 3.2, hT * 0.36);

    // Specular glass highlight streak along left shoulder
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rx + 5, ry + hT * 0.22);
    ctx.lineTo(rx + 5, ry + hT * 0.76);
    ctx.stroke();
    ctx.restore();
  }

  _drawAnalogVU(ctx, x, y, w, h, val, pk, bgCol, needleCol, label, isLightDial = false) {
    ctx.save();
    // Recessed brushed bezel frame
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 7); ctx.fill();

    ctx.fillStyle = bgCol;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill();
    ctx.save(); ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = isLightDial ? 0.28 : 0.16;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    if (!this._vuBulbCache) this._vuBulbCache = new Map();
    const bKey = `${x | 0}:${y | 0}:${w | 0}:${h | 0}:${isLightDial ? 1 : 0}`;
    let pair = this._vuBulbCache.get(bKey);
    if (!pair) {
      if (this._vuBulbCache.size > 48) this._vuBulbCache.clear();
      const gL = ctx.createRadialGradient(x + w * 0.27, y + h * 0.04, 1, x + w * 0.27, y + h * 0.09, Math.max(24, w * 0.38));
      gL.addColorStop(0, isLightDial ? 'rgba(255, 242, 198, 0.42)' : 'rgba(255, 226, 160, 0.24)');
      gL.addColorStop(0.5, isLightDial ? 'rgba(255, 198, 108, 0.16)' : 'rgba(130, 210, 255, 0.09)');
      gL.addColorStop(1, 'rgba(0, 0, 0, 0)');
      const gR = ctx.createRadialGradient(x + w * 0.73, y + h * 0.04, 1, x + w * 0.73, y + h * 0.09, Math.max(24, w * 0.38));
      gR.addColorStop(0, isLightDial ? 'rgba(255, 242, 198, 0.42)' : 'rgba(255, 226, 160, 0.24)');
      gR.addColorStop(0.5, isLightDial ? 'rgba(255, 198, 108, 0.16)' : 'rgba(130, 210, 255, 0.09)');
      gR.addColorStop(1, 'rgba(0, 0, 0, 0)');
      pair = [gL, gR];
      this._vuBulbCache.set(bKey, pair);
    }
    ctx.fillStyle = pair[0]; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = pair[1]; ctx.fillRect(x, y, w, h);

    const cx = x + w * 0.5, cy = y + h * 1.08;
    const r = Math.max(14, Math.min(w * 0.44, h * 0.86));
    const startA = -Math.PI * 0.78;
    const spanA = Math.PI * 0.56;

    // Main calibrated arc + red overload zone
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + spanA * 0.78);
    ctx.strokeStyle = isLightDial ? 'rgba(15,23,42,0.62)' : 'rgba(255,255,255,0.52)';
    ctx.lineWidth = 1.8; ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, startA + spanA * 0.78, startA + spanA);
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 4.2; ctx.stroke();

    // Inner Watt percentage secondary hairline scale
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2, r - 11), startA, startA + spanA);
    ctx.strokeStyle = isLightDial ? 'rgba(15,23,42,0.24)' : 'rgba(255,255,255,0.20)';
    ctx.lineWidth = 1; ctx.stroke();

    // Fine intermediate graduations (20 ticks)
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const a = startA + u * spanA;
      const major = i % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (major ? 8 : 4.5)), cy + Math.sin(a) * (r - (major ? 8 : 4.5)));
      ctx.lineTo(cx + Math.cos(a) * (r + (major ? 2.5 : 0.5)), cy + Math.sin(a) * (r + (major ? 2.5 : 0.5)));
      ctx.strokeStyle = u >= 0.78 ? '#ef4444' : isLightDial ? 'rgba(15,23,42,0.75)' : 'rgba(255,255,255,0.68)';
      ctx.lineWidth = major ? 1.5 : 1; ctx.stroke();
    }

    // Silkscreened calibrated dB numerals along scale arc (when meter is large enough)
    if (w > 120) {
      ctx.font = `700 ${Math.max(8, Math.min(10, Math.round(w * 0.03)))}px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let m = 0; m < VU_SCALE_MARKS.length; m++) {
        const mk = VU_SCALE_MARKS[m];
        const a = startA + mk.t * spanA;
        const tx = cx + Math.cos(a) * (r - 19);
        const ty = cy + Math.sin(a) * (r - 19);
        ctx.fillStyle = mk.t >= 0.78 ? '#ef4444' : isLightDial ? '#1e293b' : 'rgba(241,245,249,0.84)';
        ctx.fillText(mk.txt, tx, ty);
      }
      ctx.textBaseline = 'alphabetic';
    }

    // Red peak-hold tick
    if (pk > 0.02) {
      const pa = startA + Math.min(1, pk) * spanA;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(pa) * (r - 12), cy + Math.sin(pa) * (r - 12));
      ctx.lineTo(cx + Math.cos(pa) * (r + 4), cy + Math.sin(pa) * (r + 4));
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.8; ctx.stroke();
    }

    // Parallax drop-shadow cast by physical needle onto recessed dial face
    const na = startA + Math.min(1, Math.max(0, val)) * spanA;
    ctx.beginPath();
    ctx.moveTo(cx + 3, cy + 2);
    ctx.lineTo(cx + Math.cos(na) * (r + 5) + 3, cy + Math.sin(na) * (r + 5) + 2);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)'; ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.stroke();

    // Crisp tapered physical needle
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r + 5), cy + Math.sin(na) * (r + 5));
    ctx.strokeStyle = needleCol; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke();

    // Jewel pivot cap
    ctx.fillStyle = isLightDial ? '#cbd5e1' : '#090d14';
    ctx.beginPath(); ctx.arc(cx, y + h, Math.min(26, w * 0.12), Math.PI, 0); ctx.fill();
    ctx.strokeStyle = isLightDial ? '#64748b' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1; ctx.stroke();

    ctx.font = `700 ${w > 110 ? 9.5 : 8}px ${MONO_FONT}`;
    ctx.fillStyle = isLightDial ? '#1e293b' : 'rgba(255,255,255,0.84)';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, y + h - 18);
    ctx.restore();
    drawOpticalGlassOverlay(ctx, x, y, w, h, 6, 0.12);
    ctx.restore();
  }

  _drawTapeReel(ctx, cx, cy, r, angle, accent, flanges = 3, packFill = 0.72) {
    ctx.save();
    // Cast reel shadow onto brushed deck plate
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.arc(cx + 3, cy + 5, r + 1, 0, Math.PI * 2); ctx.fill();

    // Dark ferric-oxide magnetic tape pack wound beneath aluminum flange
    ctx.beginPath(); ctx.arc(cx, cy, r * packFill, 0, Math.PI * 2);
    ctx.fillStyle = '#241812'; ctx.fill();
    ctx.strokeStyle = '#3d281d'; ctx.lineWidth = 1.5; ctx.stroke();

    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Machined brushed aluminum NAB flange
    const fg = ctx.createLinearGradient(-r, -r, r, r);
    fg.addColorStop(0, '#94a3b8');
    fg.addColorStop(0.45, '#e2e8f0');
    fg.addColorStop(1, '#475569');
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fg; ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 1.8; ctx.stroke();

    // Cutout NAB windows showing dark oxide magnetic tape underneath
    for (let i = 0; i < flanges; i++) {
      const a0 = (i / flanges) * Math.PI * 2 + 0.18;
      const a1 = ((i + 1) / flanges) * Math.PI * 2 - 0.18;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.84, a0, a1);
      ctx.arc(0, 0, r * 0.36, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = '#18110d'; ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)'; ctx.lineWidth = 1.2; ctx.stroke();
    }

    // Machined NAB trident hub clamp
    ctx.beginPath(); ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0'; ctx.fill();
    ctx.restore();
  }

  _drawTapePath(ctx, lx, rx, yReel, yGuide, r) {
    ctx.save();
    // Ferric tape ribbon routed from left reel through chrome tension rollers & headblock to right reel
    ctx.strokeStyle = '#4a3123';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(lx - r * 0.65, yReel + r * 0.2);
    ctx.lineTo(lx - r * 0.35, yGuide);
    ctx.lineTo(rx + r * 0.35, yGuide);
    ctx.lineTo(rx + r * 0.65, yReel + r * 0.2);
    ctx.stroke();
    // Machined stainless tension rollers + central record/repro headblock shield
    for (const gx of [lx - r * 0.35, rx + r * 0.35]) {
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath(); ctx.arc(gx, yGuide, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.arc(gx, yGuide, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    const midX = (lx + rx) * 0.5;
    ctx.fillStyle = '#1e242c';
    ctx.beginPath(); ctx.roundRect(midX - 38, yGuide - 10, 76, 16, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  _drawBottomBar(ctx, bx, by, bw, bh, barCol, clipCol = '#ef4444') {
    ctx.fillStyle = '#05080d';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill();
    const colW = bw / 24;
    const segH = 4, segGap = 2;
    for (let i = 0; i < 24; i++) {
      const barH = this.bands[i] * (bh - 14);
      const x = bx + i * colW + 3;
      const wBar = Math.max(2.5, colW - 6);
      const bottomY = by + bh - 7;
      ctx.fillStyle = i > 19 ? clipCol : barCol;
      for (let sy = bottomY - segH; sy >= bottomY - barH; sy -= (segH + segGap)) {
        ctx.fillRect(x, sy, wBar, segH);
      }
      if (this.peaks[i] > 0.015) {
        const pkY = bottomY - this.peaks[i] * (bh - 14) - 2;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, pkY, wBar, 2);
      }
    }
    drawOpticalGlassOverlay(ctx, bx, by, bw, bh, 6, 0.07);
  }

  _getCachedDynGrad(ctx, key, factory) {
    if (this._dynGradCtx !== ctx) {
      this._dynGradCache.clear();
      this._dynGradCtx = ctx;
    }
    let g = this._dynGradCache.get(key);
    if (!g) {
      if (this._dynGradCache.size > 48) this._dynGradCache.clear();
      g = factory();
      this._dynGradCache.set(key, g);
    }
    return g;
  }

  _drawAnalogVUStatic(ctx, x, y, w, h, bgCol, label, isLightDial = false) {
    ctx.save();
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 7); ctx.fill();

    ctx.fillStyle = bgCol;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill();
    ctx.save(); ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = isLightDial ? 0.28 : 0.16;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    const gL = ctx.createRadialGradient(x + w * 0.27, y + h * 0.04, 1, x + w * 0.27, y + h * 0.09, Math.max(24, w * 0.38));
    gL.addColorStop(0, isLightDial ? 'rgba(255, 242, 198, 0.42)' : 'rgba(255, 226, 160, 0.24)');
    gL.addColorStop(0.5, isLightDial ? 'rgba(255, 198, 108, 0.16)' : 'rgba(130, 210, 255, 0.09)');
    gL.addColorStop(1, 'rgba(0, 0, 0, 0)');
    const gR = ctx.createRadialGradient(x + w * 0.73, y + h * 0.04, 1, x + w * 0.73, y + h * 0.09, Math.max(24, w * 0.38));
    gR.addColorStop(0, isLightDial ? 'rgba(255, 242, 198, 0.42)' : 'rgba(255, 226, 160, 0.24)');
    gR.addColorStop(0.5, isLightDial ? 'rgba(255, 198, 108, 0.16)' : 'rgba(130, 210, 255, 0.09)');
    gR.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gL; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = gR; ctx.fillRect(x, y, w, h);

    const cx = x + w * 0.5, cy = y + h * 1.08;
    const r = Math.max(14, Math.min(w * 0.44, h * 0.86));
    const startA = -Math.PI * 0.78;
    const spanA = Math.PI * 0.56;

    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + spanA * 0.78);
    ctx.strokeStyle = isLightDial ? 'rgba(15,23,42,0.62)' : 'rgba(255,255,255,0.52)';
    ctx.lineWidth = 1.8; ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, startA + spanA * 0.78, startA + spanA);
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 4.2; ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2, r - 11), startA, startA + spanA);
    ctx.strokeStyle = isLightDial ? 'rgba(15,23,42,0.24)' : 'rgba(255,255,255,0.20)';
    ctx.lineWidth = 1; ctx.stroke();

    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const a = startA + u * spanA;
      const major = i % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (major ? 8 : 4.5)), cy + Math.sin(a) * (r - (major ? 8 : 4.5)));
      ctx.lineTo(cx + Math.cos(a) * (r + (major ? 2.5 : 0.5)), cy + Math.sin(a) * (r + (major ? 2.5 : 0.5)));
      ctx.strokeStyle = u >= 0.78 ? '#ef4444' : isLightDial ? 'rgba(15,23,42,0.75)' : 'rgba(255,255,255,0.68)';
      ctx.lineWidth = major ? 1.5 : 1; ctx.stroke();
    }

    if (w > 120) {
      ctx.font = `700 ${Math.max(8, Math.min(10, Math.round(w * 0.03)))}px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let m = 0; m < VU_SCALE_MARKS.length; m++) {
        const mk = VU_SCALE_MARKS[m];
        const a = startA + mk.t * spanA;
        ctx.fillStyle = mk.t >= 0.78 ? '#ef4444' : isLightDial ? '#1e293b' : 'rgba(241,245,249,0.84)';
        ctx.fillText(mk.txt, cx + Math.cos(a) * (r - 19), cy + Math.sin(a) * (r - 19));
      }
      ctx.textBaseline = 'alphabetic';
    }

    ctx.font = `700 ${w > 110 ? 9.5 : 8}px ${MONO_FONT}`;
    ctx.fillStyle = isLightDial ? '#1e293b' : 'rgba(255,255,255,0.84)';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, y + h - 18);
    ctx.restore();
    drawOpticalGlassOverlay(ctx, x, y, w, h, 6, 0.12);
    ctx.restore();
  }

  _drawAnalogVUDynamic(ctx, x, y, w, h, val, pk, needleCol, isLightDial = false) {
    // Analytical clipping to bottom edge (y + h) eliminates 2 roundRect clip masks + save/restore per frame
    const bottomY = y + h;
    const cx = x + w * 0.5, cy = y + h * 1.08;
    const r = Math.max(14, Math.min(w * 0.44, h * 0.86));
    const startA = -Math.PI * 0.78;
    const spanA = Math.PI * 0.56;

    if (pk > 0.02) {
      const pa = startA + Math.min(1, pk) * spanA;
      const cp = Math.cos(pa), sp = Math.sin(pa);
      let r0 = r - 12;
      if (cy + sp * r0 > bottomY) r0 = (bottomY - cy) / sp;
      const r1 = r + 4;
      if (r1 > r0) {
        ctx.beginPath();
        ctx.moveTo(cx + cp * r0, cy + sp * r0);
        ctx.lineTo(cx + cp * r1, cy + sp * r1);
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.8; ctx.stroke();
      }
    }

    const na = startA + Math.min(1, Math.max(0, val)) * spanA;
    const ca = Math.cos(na), sa = Math.sin(na);
    const tipR = r + 5;
    const t0s = (bottomY - (cy + 2)) / sa;
    const t0 = (bottomY - cy) / sa;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 3 + ca * t0s, bottomY);
    ctx.lineTo(cx + ca * tipR + 3, cy + sa * tipR + 2);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)'; ctx.lineWidth = 3.2; ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + ca * t0, bottomY);
    ctx.lineTo(cx + ca * tipR, cy + sa * tipR);
    ctx.strokeStyle = needleCol; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.lineCap = 'butt';

    ctx.fillStyle = isLightDial ? '#cbd5e1' : '#090d14';
    ctx.beginPath(); ctx.arc(cx, bottomY, Math.min(26, w * 0.12), Math.PI, 0); ctx.fill();
    ctx.strokeStyle = isLightDial ? '#64748b' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1; ctx.stroke();
  }

  _drawVacuumTubeStatic(ctx, cx, cy, wT, hT) {
    ctx.save();
    const rx = cx - wT * 0.5, ry = cy - hT * 0.5;
    ctx.fillStyle = '#06080c';
    ctx.beginPath(); ctx.roundRect(rx - 4, ry - 4, wT + 8, hT + 8, 6); ctx.fill();
    ctx.beginPath();
    ctx.roundRect(rx + 2, ry + 2, wT - 4, hT - 6, [wT * 0.42, wT * 0.42, 3, 3]);
    ctx.fillStyle = 'rgba(210, 225, 240, 0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(180, 192, 208, 0.38)';
    ctx.beginPath();
    ctx.arc(cx, ry + wT * 0.36, wT * 0.34, Math.PI, 0);
    ctx.fill();

    ctx.fillStyle = '#1f242c';
    ctx.fillRect(cx - wT * 0.22, cy - hT * 0.16, wT * 0.44, hT * 0.42);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rx + 5, ry + hT * 0.22);
    ctx.lineTo(rx + 5, ry + hT * 0.76);
    ctx.stroke();
    ctx.restore();
  }

  _getTubeSprite(wT, hT, glowRgb, dpr) {
    const key = `${wT | 0}:${hT | 0}:${glowRgb}:${Math.round(dpr * 100)}`;
    let sp = this._tubeSprites.get(key);
    if (sp) return sp;
    const rad = wT * 1.1;
    const size = Math.ceil((rad + hT * 0.1 + 2) * 2);
    const canvas = createOffscreenSprite(Math.max(1, Math.round(size * dpr)), Math.max(1, Math.round(size * dpr)));
    if (!canvas) return null;
    const sctx = canvas.getContext('2d');
    if (!sctx) return null;
    if (typeof sctx.setTransform === 'function') sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const half = size * 0.5;
    const g = sctx.createRadialGradient(half, half + hT * 0.08, 2, half, half + hT * 0.08, rad);
    g.addColorStop(0, `rgba(${glowRgb}, 0.85)`);
    g.addColorStop(0.55, `rgba(${glowRgb}, 0.28)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = g;
    sctx.beginPath(); sctx.arc(half, half, wT * 1.05, 0, Math.PI * 2); sctx.fill();
    sp = { canvas, size, half };
    if (this._tubeSprites.size > 24) this._tubeSprites.clear();
    this._tubeSprites.set(key, sp);
    return sp;
  }

  _drawVacuumTubeDynamic(ctx, cx, cy, wT, hT, glowRgb, energy, dpr = 1) {
    const sp = this._getTubeSprite(wT, hT, glowRgb, dpr);
    ctx.globalAlpha = 0.55 + energy * 0.45;
    if (sp) {
      ctx.drawImage(sp.canvas, cx - sp.half, cy - sp.half, sp.size, sp.size);
    } else {
      const gKey = `tg:${cx | 0}:${cy | 0}:${wT | 0}:${hT | 0}:${glowRgb}`;
      const glow = this._getCachedDynGrad(ctx, gKey, () => {
        const g = ctx.createRadialGradient(cx, cy + hT * 0.08, 2, cx, cy + hT * 0.08, wT * 1.1);
        g.addColorStop(0, `rgba(${glowRgb}, 0.85)`);
        g.addColorStop(0.55, `rgba(${glowRgb}, 0.28)`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        return g;
      });
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(cx, cy, wT * 1.05, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.85 + energy * 0.15;
    ctx.fillStyle = `rgb(${glowRgb})`;
    ctx.fillRect(cx - 1.6, cy - hT * 0.14, 3.2, hT * 0.36);
    ctx.globalAlpha = 1;
  }

  _drawBottomBarStatic(ctx, bx, by, bw, bh) {
    ctx.fillStyle = '#05080d';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill();
    drawOpticalGlassOverlay(ctx, bx, by, bw, bh, 6, 0.07);
  }

  _drawBottomBarDynamic(ctx, bx, by, bw, bh, barCol, clipCol = '#ef4444') {
    const colW = bw / 24;
    const segH = 4, segGap = 2, step = segH + segGap;
    const wBar = Math.max(2.5, colW - 6);
    const bottomY = by + bh - 7;
    const maxBarH = bh - 14;
    let highestBar = 0;

    ctx.fillStyle = barCol;
    let x = bx + 3;
    for (let i = 0; i < 20; i++) {
      const nSeg = Math.floor((this.bands[i] * maxBarH + segGap) / step);
      if (nSeg > 0) {
        const topH = nSeg * step - segGap;
        if (topH > highestBar) highestBar = topH;
        ctx.fillRect(x, bottomY - topH, wBar, topH);
      }
      x += colW;
    }
    ctx.fillStyle = clipCol;
    for (let i = 20; i < 24; i++) {
      const nSeg = Math.floor((this.bands[i] * maxBarH + segGap) / step);
      if (nSeg > 0) {
        const topH = nSeg * step - segGap;
        if (topH > highestBar) highestBar = topH;
        ctx.fillRect(x, bottomY - topH, wBar, topH);
      }
      x += colW;
    }
    // Single horizontal pass carves segment gaps across all 24 columns at once
    if (highestBar > segH) {
      ctx.fillStyle = '#05080d';
      for (let gy = bottomY - segH - segGap; gy >= bottomY - highestBar; gy -= step) {
        ctx.fillRect(bx + 2, gy, bw - 4, segGap);
      }
    }
    ctx.fillStyle = '#ffffff';
    x = bx + 3;
    for (let i = 0; i < 24; i++) {
      if (this.peaks[i] > 0.015) {
        ctx.fillRect(x, bottomY - this.peaks[i] * maxBarH - 2, wBar, 2);
      }
      x += colW;
    }
  }

  _drawTapeReelDynamic(ctx, cx, cy, r, angle, accent, flanges = 3) {
    // Cached-gradient vector path avoids >256px canvas sprite batch flushes at 4K.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const fg = this._getCachedDynGrad(ctx, `rf:${r | 0}`, () => {
      const g = ctx.createLinearGradient(-r, -r, r, r);
      g.addColorStop(0, '#94a3b8');
      g.addColorStop(0.45, '#e2e8f0');
      g.addColorStop(1, '#475569');
      return g;
    });
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fg; ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 1.8; ctx.stroke();

    ctx.fillStyle = '#18110d';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < flanges; i++) {
      const a0 = (i / flanges) * Math.PI * 2 + 0.18;
      const a1 = ((i + 1) / flanges) * Math.PI * 2 - 0.18;
      ctx.moveTo(Math.cos(a0) * r * 0.84, Math.sin(a0) * r * 0.84);
      ctx.arc(0, 0, r * 0.84, a0, a1);
      ctx.arc(0, 0, r * 0.36, a1, a0, true);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    ctx.beginPath(); ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0'; ctx.fill();
    ctx.restore();
  }

  _drawTintOverlay(ctx, rx, ry, rw, rh) {
    if (this.vfdSubMode !== 1 && this.vfdSubMode !== 2) return;
    const tKey = `tint:${rx | 0}:${ry | 0}:${rw | 0}:${rh | 0}:${this.vfdSubMode}`;
    const lg = this._getCachedDynGrad(ctx, tKey, () => {
      const g = ctx.createRadialGradient(rx + rw * 0.5, ry + rh * 0.46, 12, rx + rw * 0.5, ry + rh * 0.5, rw * 0.56);
      if (this.vfdSubMode === 1) {
        g.addColorStop(0, 'rgba(255, 166, 72, 0.19)');
        g.addColorStop(1, 'rgba(255, 132, 36, 0)');
      } else {
        g.addColorStop(0, 'rgba(56, 204, 255, 0.19)');
        g.addColorStop(1, 'rgba(16, 185, 129, 0)');
      }
      return g;
    });
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 10);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.58 + this.energy * 0.42;
    ctx.fillStyle = lg;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    const d = data || {};
    const ds = this.dspState;
    const rawSf = d.soundfield ?? ds?.soundfield ?? 'off';
    this._curSoundfield = rawSf === 'plate' ? 'studio' : rawSf;
    this._curMasterBypass = !!(d.masterBypass ?? ds?.masterBypass);
    this._curEqBypass = !!(d.eqBypass ?? ds?.eqBypass);
    this._curDbfb = !!(d.dbfb ?? ds?.dbfb);
    this._curSfMix = Number.isFinite(d.sfMix) ? d.sfMix : (Number.isFinite(ds?.sfMix) ? ds.sfMix : this._curSfMix);
    if (Number.isFinite(d.volume)) this.volume = Math.max(0, Math.min(1, d.volume));
    else if (Number.isFinite(ds?.volume)) this.volume = Math.max(0, Math.min(1, ds.volume));

    this.hitCount = 0;
    this._scale = 1;
    this._offX = 0;
    this._offY = 0;

    this._update(d, dt);
    const s = HIFI_SPECS[mode] || HIFI_SPECS['hifi8-sony-es'];
    const isLight = s.finish === 'silver' || s.finish === 'champagne';

    const ES_BTNS = [
      ['HALL', 'setSoundfield', 'hall'],
      ['JAZZ', 'setSoundfield', 'jazz'],
      ['STADIUM', 'setSoundfield', 'stadium'],
      ['LIVE', 'setSoundfield', 'live'],
      ['STUDIO', 'setSoundfield', 'studio'],
      ['DIRECT', 'toggleMasterBypass', 0],
      ['DBFB', 'dbfb', 0],
    ];

    if (HIFI_CACHED_MODES.has(mode)) {
      this._plateIds.add(mode);
      const ambOn = !!ambientBackdrop.enabled;
      if (ambOn) {
        ambientBackdrop.render(ctx, w, h, this.energy, dt);
      } else if (typeof ambientBackdrop._advanceState === 'function') {
        ambientBackdrop._advanceState(this.energy, dt);
      }
      const dpr = resolveCanvasDpr(ctx);
      const variantKey = `${ambientVariantKey(ambientBackdrop)}|vfd:${this.vfdSubMode || 0}|ctrl:${this.showControls ? 1 : 0}`;
      const startHits = this.hitCount;

      const drawStaticPlate = (pctx) => {
        if (!ambOn) {
          ambientBackdrop.render(pctx, w, h, this.energy, 0);
        }
        const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.55 });
        drawChassisShadow(pctx, rx, ry, rw, rh, 10);
        drawMachinedChassis(pctx, rx, ry, rw, rh, { finish: s.finish, screws: true, radius: 10 });
        if (s.brand === 'SONY') {
          const sonyW = drawSonyLogo(pctx, rx + 28, ry + 36, 15, { finish: 'obsidian' }) || 85;
          drawSonyEsBadge(pctx, rx + 28 + Math.ceil(sonyW) + 10, ry + 22, 16, { finish: 'gold' });
        } else {
          drawHardwareEmblem(pctx, s.brand, rx + 28, ry + 36, 15, {
            finish: s.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome',
          });
        }
        pctx.font = `700 9.5px ${MONO_FONT}`;
        pctx.fillStyle = isLight ? '#1e293b' : 'rgba(226,232,240,0.82)';
        pctx.textAlign = 'right';
        pctx.fillText(s.sub, rx + rw - 28, ry + 34);

        if (mode === 'hifi8-sony-es') {
          const vuW = rw * 0.42, vuH = rh * 0.43;
          this._drawAnalogVUStatic(pctx, rx + rw * 0.055, ry + 54, vuW, vuH, '#06151c', 'CH-L POWER (WATTS)');
          this._drawAnalogVUStatic(pctx, rx + rw * 0.525, ry + 54, vuW, vuH, '#06151c', 'CH-R POWER (WATTS)');

          const volX = rx + rw * 0.08, mixX = rx + rw * 0.92, knobY = ry + rh - 36;
          this._drawKnob(pctx, volX, knobY, 18, -2.2 + this.volume * 4.4, true);
          this._drawKnob(pctx, mixX, knobY, 18, -2.2 + Math.max(0, Math.min(1, this._curSfMix / 0.85)) * 4.4, true);
          pctx.font = `700 8px ${MONO_FONT}`;
          pctx.fillStyle = '#332919';
          pctx.textAlign = 'center';
          pctx.fillText('VOLUME', volX, Math.min(ry + rh - 6, knobY + 28));
          pctx.fillText('SPACE MIX', mixX, Math.min(ry + rh - 6, knobY + 28));

          let btnRow = null;
          let barY = ry + 54 + vuH + 14;
          let barH = Math.max(24, rh - (54 + vuH + 30));
          if (this.showControls) {
            const btnX0 = rx + rw * 0.14;
            const btnTotalW = rw * 0.72;
            const btnGap = Math.max(4, Math.min(8, btnTotalW * 0.01));
            const btnH = Math.max(14, Math.min(22, rh * 0.062));
            const btnY = ry + 54 + vuH + 10;
            const btnW = (btnTotalW - btnGap * (ES_BTNS.length - 1)) / ES_BTNS.length;
            btnRow = [];
            for (let i = 0; i < ES_BTNS.length; i++) {
              const [lbl, act, prm] = ES_BTNS[i];
              const bx = btnX0 + i * (btnW + btnGap);
              const bg = pctx.createLinearGradient(bx, btnY, bx, btnY + btnH);
              bg.addColorStop(0, '#efe3cb');
              bg.addColorStop(0.5, '#d7c6a6');
              bg.addColorStop(1, '#b5a27f');
              pctx.fillStyle = '#3a2f1c';
              pctx.beginPath(); pctx.roundRect(bx - 1, btnY - 1, btnW + 2, btnH + 2, 3); pctx.fill();
              pctx.fillStyle = bg;
              pctx.beginPath(); pctx.roundRect(bx, btnY, btnW, btnH, 2.2); pctx.fill();
              pctx.fillStyle = 'rgba(255,255,255,0.68)';
              pctx.fillRect(bx + 1, btnY, Math.max(0, btnW - 2), 1);
              pctx.fillStyle = '#1e170e';
              pctx.font = `700 ${Math.max(6.5, Math.min(8.2, btnW * 0.12))}px ${MONO_FONT}`;
              pctx.textAlign = 'center';
              pctx.textBaseline = 'middle';
              pctx.fillText(lbl, bx + btnW * 0.5, btnY + btnH * 0.5 + 1, Math.max(8, btnW - 6));
              pctx.textBaseline = 'alphabetic';
              this._addHit(bx, btnY, btnW, btnH, act, prm, 0, 0, lbl);
              btnRow.push({ x: bx, y: btnY, w: btnW, h: btnH, act, prm, lbl });
            }
            this._addHit(volX - 24, knobY - 24, 48, 48, 'volKnob', 0, knobY - 24, knobY + 24, 'VOLUME');
            this._addHit(mixX - 24, knobY - 24, 48, 48, 'sfMixKnob', 0, knobY - 24, knobY + 24, 'SPACE MIX');
            barY = btnY + btnH + 8;
            barH = Math.max(20, rh - (barY - ry) - 14);
          }

          this._drawBottomBarStatic(pctx, rx + rw * 0.14, barY, rw * 0.72, barH);
          const hits = [];
          for (let i = startHits; i < this.hitCount; i++) hits.push({ ...this.hits[i] });
          return { rx, ry, rw, rh, vuW, vuH, barY, barH, volX, mixX, knobY, btnRow, hits };
        }
        if (mode === 'hifi8-mcintosh') {
          const capW = Math.max(8, rw * 0.012);
          const capL = pctx.createLinearGradient(rx + 2, ry, rx + 2 + capW, ry);
          capL.addColorStop(0, '#64748b'); capL.addColorStop(0.45, '#f1f5f9'); capL.addColorStop(1, '#334155');
          pctx.fillStyle = capL;
          pctx.fillRect(rx + 2, ry + 8, capW, rh - 16);
          const capR = pctx.createLinearGradient(rx + rw - capW - 2, ry, rx + rw - 2, ry);
          capR.addColorStop(0, '#334155'); capR.addColorStop(0.55, '#f1f5f9'); capR.addColorStop(1, '#64748b');
          pctx.fillStyle = capR;
          pctx.fillRect(rx + rw - capW - 2, ry + 8, capW, rh - 16);

          const vuW = rw * 0.37, vuH = rh * 0.44;
          this._drawAnalogVUStatic(pctx, rx + rw * 0.045, ry + 54, vuW, vuH, '#042246', 'LEFT OUTPUT WATTS');
          this._drawAnalogVUStatic(pctx, rx + rw * 0.585, ry + 54, vuW, vuH, '#042246', 'RIGHT OUTPUT WATTS');

          const bayX = rx + rw * 0.5 - 46, bayY = ry + 56, bayW = 92, bayH = 128;
          pctx.fillStyle = '#04070a';
          pctx.beginPath(); pctx.roundRect(bayX, bayY, bayW, bayH, 6); pctx.fill();
          pctx.strokeStyle = 'rgba(78, 242, 136, 0.24)'; pctx.lineWidth = 1; pctx.stroke();
          for (let t = 0; t < 4; t++) {
            const tx = rx + rw * 0.5 + (t < 2 ? -22 : 22);
            const ty = ry + 90 + (t % 2) * 58;
            this._drawVacuumTubeStatic(pctx, tx, ty, 22, 42);
          }
          pctx.font = `700 8px ${MONO_FONT}`;
          pctx.fillStyle = '#4ef288';
          pctx.textAlign = 'center';
          pctx.fillText('12AX7A HYBRID', rx + rw * 0.5, bayY + bayH + 14);

          this._drawKnob(pctx, rx + rw * 0.08, ry + rh - 44, 19, -0.7, false);
          this._drawKnob(pctx, rx + rw * 0.92, ry + rh - 44, 19, 0.4, false);
          pctx.font = `700 8.5px ${MONO_FONT}`;
          pctx.fillStyle = '#4ef288';
          pctx.fillText('INPUT', rx + rw * 0.08, ry + rh - 14);
          pctx.fillText('VOLUME', rx + rw * 0.92, ry + rh - 14);
          this._drawBottomBarStatic(pctx, rx + rw * 0.14, ry + 54 + vuH + 14, rw * 0.72, rh - (54 + vuH + 30));
          return { rx, ry, rw, rh, vuW, vuH };
        }
        if (mode === 'hifi8-accuphase') {
          const vuW = rw * 0.42, vuH = rh * 0.41;
          this._drawAnalogVUStatic(pctx, rx + rw * 0.055, ry + 54, vuW, vuH, '#2b200a', 'LEFT CLASS-A dB');
          this._drawAnalogVUStatic(pctx, rx + rw * 0.525, ry + 54, vuW, vuH, '#2b200a', 'RIGHT CLASS-A dB');
          const gx = rx + rw * 0.5 - 92, gy = ry + 54 + vuH - 36;
          pctx.fillStyle = '#0c0804'; pctx.beginPath(); pctx.roundRect(gx, gy, 184, 28, 4); pctx.fill();
          this._drawKnob(pctx, rx + rw * 0.08, ry + rh - 36, 18, -0.5, true);
          this._drawKnob(pctx, rx + rw * 0.92, ry + rh - 36, 18, 0.3, true);
          this._drawBottomBarStatic(pctx, rx + rw * 0.14, ry + 54 + vuH + 14, rw * 0.72, rh - (54 + vuH + 30));
          return { rx, ry, rw, rh, vuW, vuH, gy };
        }
        if (mode === 'hifi8-nagra') {
          const rr = Math.min(rw * 0.155, rh * 0.255);
          const lx = rx + rw * 0.22, rrx = rx + rw * 0.78, ryReel = ry + rh * 0.40;
          this._drawTapePath(pctx, lx, rrx, ryReel, ry + rh * 0.66, rr);
          // Cast reel shadows & oxide magnetic tape packs baked into Stage 1
          for (const [cx, packFill] of [[lx, 0.78], [rrx, 0.64]]) {
            pctx.fillStyle = 'rgba(0,0,0,0.45)';
            pctx.beginPath(); pctx.arc(cx + 3, ryReel + 5, rr + 1, 0, Math.PI * 2); pctx.fill();
            pctx.beginPath(); pctx.arc(cx, ryReel, rr * packFill, 0, Math.PI * 2);
            pctx.fillStyle = '#241812'; pctx.fill();
            pctx.strokeStyle = '#3d281d'; pctx.lineWidth = 1.5; pctx.stroke();
          }
          const mx = rx + rw * 0.38, my = ry + 56, mw = rw * 0.24, mh = rh * 0.39;
          pctx.fillStyle = '#11161c'; pctx.beginPath(); pctx.roundRect(mx, my, mw, mh, 8); pctx.fill();
          const pivX = mx + mw * 0.5, pivY = my + mh * 0.9, mr = Math.min(mw * 0.44, mh * 0.72);
          pctx.strokeStyle = 'rgba(255,255,255,0.45)'; pctx.lineWidth = 1.6;
          pctx.beginPath(); pctx.arc(pivX, pivY, mr, -Math.PI * 0.8, -Math.PI * 0.2); pctx.stroke();
          pctx.font = `700 8px ${MONO_FONT}`; pctx.fillStyle = '#e2e8f0'; pctx.textAlign = 'center';
          pctx.fillText('MODULOMETER L/R', pivX, my + mh - 8);
          drawOpticalGlassOverlay(pctx, mx, my, mw, mh, 8, 0.11);
          this._drawBottomBarStatic(pctx, rx + 28, ry + rh * 0.73, rw - 56, rh * 0.21);
          return { rx, ry, rw, rh, rr, lx, rrx, ryReel, pivX, pivY, mr };
        }
        // hifi8-technics
        const vuW = rw * 0.43, vuH = rh * 0.45;
        this._drawAnalogVUStatic(pctx, rx + rw * 0.045, ry + 54, vuW, vuH, '#2a2110', 'LEFT POWER WATTS');
        this._drawAnalogVUStatic(pctx, rx + rw * 0.525, ry + 54, vuW, vuH, '#2a2110', 'RIGHT POWER WATTS');
        this._drawKnob(pctx, rx + rw * 0.08, ry + rh - 36, 18, -0.8, false);
        this._drawKnob(pctx, rx + rw * 0.92, ry + rh - 36, 18, 0.5, false);
        this._drawBottomBarStatic(pctx, rx + rw * 0.14, ry + 54 + vuH + 14, rw * 0.72, rh - (54 + vuH + 30));
        return { rx, ry, rw, rh, vuW, vuH };
      };

      const entry = deckPlateCache.getOrRender({ presetId: mode, w, h, dpr, variantKey }, drawStaticPlate);
      let L;
      if (entry) {
        L = entry.meta;
        if (entry.hit && L.hits) {
          for (let i = 0; i < L.hits.length && this.hitCount < this.hits.length; i++) {
            Object.assign(this.hits[this.hitCount++], L.hits[i]);
          }
        }
        deckPlateCache.blit(ctx, entry, { clear: !ambOn });
      } else {
        L = drawStaticPlate(ctx);
      }

      // Stage 2: Dynamic needles, glowing tube cores, spinning reels, spectrum segments & tint overlay
      if (mode === 'hifi8-sony-es') {
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.055, L.ry + 54, L.vuW, L.vuH, this.vuL, this.vuPkL, '#fbbf24');
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.525, L.ry + 54, L.vuW, L.vuH, this.vuR, this.vuPkR, '#38bdf8');
        this._drawBottomBarDynamic(ctx, L.rx + L.rw * 0.14, L.barY ?? (L.ry + 54 + L.vuH + 14), L.rw * 0.72, L.barH ?? (L.rh - (54 + L.vuH + 30)), '#fbbf24', '#ef4444');

        // Dynamic live DSP mode readout & active LEDs on champagne ES pushbuttons
        const modeTxt = this._curMasterBypass
          ? 'BYPASS / DRY'
          : (this._curSoundfield === 'off' ? 'DIRECT' : this._curSoundfield.toUpperCase());
        const dbfbTxt = this._curDbfb ? ' · DBFB' : '';
        ctx.save();
        ctx.fillStyle = '#0c1419';
        const pillW = Math.min(200, L.rw * 0.24);
        const pillX = L.rx + (L.rw - pillW) * 0.5;
        const pillY = L.ry + 20;
        ctx.beginPath(); ctx.roundRect(pillX, pillY, pillW, 20, 4); ctx.fill();
        ctx.strokeStyle = this._curMasterBypass ? '#f87171' : '#f59e0b';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = `700 9px ${MONO_FONT}`;
        ctx.fillStyle = this._curMasterBypass ? '#fca5a5' : '#fde68a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`DSP: ${modeTxt}${dbfbTxt}`, pillX + pillW * 0.5, pillY + 10.5, pillW - 10);
        ctx.textBaseline = 'alphabetic';

        if (L.btnRow) {
          for (let i = 0; i < L.btnRow.length; i++) {
            const b = L.btnRow[i];
            const isLit = (b.act === 'setSoundfield' && !this._curMasterBypass && this._curSoundfield === b.prm)
              || (b.act === 'toggleMasterBypass' && this._curMasterBypass)
              || (b.act === 'dbfb' && this._curDbfb);
            if (isLit) {
              const col = b.act === 'toggleMasterBypass' ? '#ef4444' : (b.act === 'dbfb' ? '#38bdf8' : '#22c55e');
              ctx.fillStyle = col;
              ctx.fillRect(b.x + 5, b.y + 2, Math.max(4, b.w - 10), 2.5);
              ctx.strokeStyle = col;
              ctx.lineWidth = 1.2;
              ctx.strokeRect(b.x + 0.5, b.y + 0.5, Math.max(1, b.w - 1), Math.max(1, b.h - 1));
            }
          }
        }
        // Dynamic arc ticks for live VOLUME / SPACE MIX knobs
        if (Number.isFinite(L.volX) && Number.isFinite(L.mixX) && Number.isFinite(L.knobY)) {
          const drawArcPos = (kx, ky, norm, col) => {
            const n = Math.max(0, Math.min(1, Number.isFinite(norm) ? norm : 0));
            const a = -Math.PI * 1.25 + n * Math.PI * 1.5;
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(kx, ky, 21, -Math.PI * 1.25, a);
            ctx.stroke();
          };
          drawArcPos(L.volX, L.knobY, this.volume, '#d97706');
          drawArcPos(L.mixX, L.knobY, this._curSfMix / 0.85, '#0284c7');
        }
        // Stage 2 hover highlight (zero plate cache rebuilds on mousemove)
        if (this.showControls && this.hoverIdx >= 0 && this.hoverIdx < this.hitCount) {
          const hh = this.hits[this.hoverIdx];
          ctx.strokeStyle = 'rgba(255, 226, 150, 0.72)';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(hh.x, hh.y, hh.w, hh.h, 3);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      } else if (mode === 'hifi8-mcintosh') {
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.045, L.ry + 54, L.vuW, L.vuH, this.vuL, this.vuPkL, '#e0f2fe');
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.585, L.ry + 54, L.vuW, L.vuH, this.vuR, this.vuPkR, '#e0f2fe');
        const sp = this._getTubeSprite(22, 42, '78, 242, 136', dpr);
        const cxMid = L.rx + L.rw * 0.5;
        if (sp) {
          ctx.globalAlpha = 0.55 + this.energy * 0.45;
          for (let t = 0; t < 4; t++) {
            const tx = cxMid + (t < 2 ? -22 : 22);
            const ty = L.ry + 90 + (t % 2) * 58;
            ctx.drawImage(sp.canvas, tx - sp.half, ty - sp.half, sp.size, sp.size);
          }
          ctx.globalAlpha = 0.85 + this.energy * 0.15;
          ctx.fillStyle = 'rgb(78, 242, 136)';
          for (let t = 0; t < 4; t++) {
            const tx = cxMid + (t < 2 ? -22 : 22);
            const ty = L.ry + 90 + (t % 2) * 58;
            ctx.fillRect(tx - 1.6, ty - 5.88, 3.2, 15.12);
          }
          ctx.globalAlpha = 1;
        } else {
          for (let t = 0; t < 4; t++) {
            const tx = cxMid + (t < 2 ? -22 : 22);
            const ty = L.ry + 90 + (t % 2) * 58;
            this._drawVacuumTubeDynamic(ctx, tx, ty, 22, 42, '78, 242, 136', this.energy, dpr);
          }
        }
        this._drawBottomBarDynamic(ctx, L.rx + L.rw * 0.14, L.ry + 54 + L.vuH + 14, L.rw * 0.72, L.rh - (54 + L.vuH + 30), '#4ef288', '#ef4444');
      } else if (mode === 'hifi8-accuphase') {
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.055, L.ry + 54, L.vuW, L.vuH, this.vuL, this.vuPkL, '#fde68a');
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.525, L.ry + 54, L.vuW, L.vuH, this.vuR, this.vuPkR, '#fde68a');
        ctx.font = `800 13px ${MONO_FONT}`; ctx.fillStyle = '#ef4444'; ctx.textAlign = 'center';
        ctx.fillText(`-${Math.max(0, ((1 - this.energy) * 48)).toFixed(1)} dB   48.0kHz`, L.rx + L.rw * 0.5, L.gy + 19);
        this._drawBottomBarDynamic(ctx, L.rx + L.rw * 0.14, L.ry + 54 + L.vuH + 14, L.rw * 0.72, L.rh - (54 + L.vuH + 30), '#fbbf24', '#ef4444');
      } else if (mode === 'hifi8-nagra') {
        this._drawTapeReelDynamic(ctx, L.lx, L.ryReel, L.rr, this.reelAngle, '#f59e0b', 3);
        this._drawTapeReelDynamic(ctx, L.rrx, L.ryReel, L.rr, this.reelAngle * 1.05, '#f59e0b', 3);
        const aL = -Math.PI * 0.8 + this.vuL * Math.PI * 0.6;
        const aR = -Math.PI * 0.8 + this.vuR * Math.PI * 0.6;
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(L.pivX, L.pivY); ctx.lineTo(L.pivX + Math.cos(aL) * L.mr, L.pivY + Math.sin(aL) * L.mr); ctx.stroke();
        ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(L.pivX, L.pivY); ctx.lineTo(L.pivX + Math.cos(aR) * L.mr, L.pivY + Math.sin(aR) * L.mr); ctx.stroke();
        this._drawBottomBarDynamic(ctx, L.rx + 28, L.ry + L.rh * 0.73, L.rw - 56, L.rh * 0.21, '#f59e0b', '#ef4444');
      } else {
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.045, L.ry + 54, L.vuW, L.vuH, this.vuL, this.vuPkL, '#f8fafc');
        this._drawAnalogVUDynamic(ctx, L.rx + L.rw * 0.525, L.ry + 54, L.vuW, L.vuH, this.vuR, this.vuPkR, '#f8fafc');
        this._drawBottomBarDynamic(ctx, L.rx + L.rw * 0.14, L.ry + 54 + L.vuH + 14, L.rw * 0.72, L.rh - (54 + L.vuH + 30), '#38bdf8', '#f43f5e');
      }

      this._drawTintOverlay(ctx, L.rx, L.ry, L.rw, L.rh);
      return;
    }

    // Legacy fallback path for non-active hifi8-* decks
    ambientBackdrop.render(ctx, w, h, this.energy, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.55 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: s.finish, screws: true, radius: 10 });
    if (s.brand === 'SONY') {
      const sonyW = drawSonyLogo(ctx, rx + 28, ry + 36, 15, { finish: 'obsidian' }) || 85;
      drawSonyEsBadge(ctx, rx + 28 + Math.ceil(sonyW) + 10, ry + 22, 16, { finish: 'gold' });
    } else {
      drawHardwareEmblem(ctx, s.brand, rx + 28, ry + 36, 15, { finish: s.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome' });
    }
    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : 'rgba(226,232,240,0.82)';
    ctx.textAlign = 'right';
    ctx.fillText(s.sub, rx + rw - 28, ry + 34);

    if (mode === 'hifi8-studer') {
      const rr = Math.min(rw * 0.145, rh * 0.235);
      const lx = rx + rw * 0.21, rrx = rx + rw * 0.79, ryReel = ry + rh * 0.34;
      this._drawTapePath(ctx, lx, rrx, ryReel, ry + rh * 0.54, rr);
      this._drawTapeReel(ctx, lx, ryReel, rr, this.reelAngle, '#fb923c', 3, 0.80);
      this._drawTapeReel(ctx, rrx, ryReel, rr, this.reelAngle * 1.03, '#fb923c', 3, 0.62);
      ctx.fillStyle = '#0a0d12'; ctx.beginPath(); ctx.roundRect(rx + rw * 0.36, ry + rh * 0.24, rw * 0.28, rh * 0.14, 4); ctx.fill();
      ctx.font = `800 15px ${MONO_FONT}`; ctx.fillStyle = '#fb923c'; ctx.textAlign = 'center';
      ctx.fillText(`00:${String(Math.floor(this.time) % 60).padStart(2, '0')}:15 IPS`, rx + rw * 0.5, ry + rh * 0.33);
      const chW = (rw - 72) / 8;
      for (let c = 0; c < 8; c++) {
        this._drawAnalogVU(ctx, rx + 32 + c * chW, ry + rh * 0.61, chW - 8, rh * 0.30, this.bands[c * 3], this.peaks[c * 3], '#1c1914', '#fb923c', `TRK ${c + 1}`);
      }
    } else if (mode === 'hifi8-revox') {
      const rr = Math.min(rw * 0.155, rh * 0.255);
      const lx = rx + rw * 0.25, rrx = rx + rw * 0.75, ryReel = ry + rh * 0.37;
      this._drawTapePath(ctx, lx, rrx, ryReel, ry + rh * 0.60, rr);
      this._drawTapeReel(ctx, lx, ryReel, rr, this.reelAngle, '#fcd34d', 3, 0.76);
      this._drawTapeReel(ctx, rrx, ryReel, rr, this.reelAngle * 1.06, '#fcd34d', 3, 0.68);
      const vuW = rw * 0.28, vuH = rh * 0.26;
      this._drawAnalogVU(ctx, rx + rw * 0.06, ry + rh * 0.67, vuW, vuH, this.vuL, this.vuPkL, '#1e1b12', '#fcd34d', 'LEFT INPUT');
      this._drawAnalogVU(ctx, rx + rw * 0.66, ry + rh * 0.67, vuW, vuH, this.vuR, this.vuPkR, '#1e1b12', '#fcd34d', 'RIGHT INPUT');
      this._drawBottomBar(ctx, rx + rw * 0.36, ry + rh * 0.67, rw * 0.28, vuH, '#fcd34d', '#ef4444');
    } else if (mode === 'hifi8-beosound') {
      const gx = rx + 26, gy = ry + 54, gw = rw - 52, gh = rh - 76;
      ctx.fillStyle = '#06080d'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 8); ctx.fill();
      const cdR = Math.min(gw / 14, gh * 0.31);
      const activeCd = Math.floor(this.cdCarriage * 5.99);
      for (let i = 0; i < 6; i++) {
        const cx = gx + (gw / 6) * (i + 0.5), cy = gy + gh * 0.40;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(this.reelAngle * (i === activeCd ? 2.4 : 0.25) + i);
        const discG = ctx.createRadialGradient(0, 0, cdR * 0.22, 0, 0, cdR);
        discG.addColorStop(0, '#94a3b8'); discG.addColorStop(0.55, '#cbd5e1'); discG.addColorStop(1, '#64748b');
        ctx.beginPath(); ctx.arc(0, 0, cdR, 0, Math.PI * 2);
        ctx.fillStyle = discG; ctx.fill();
        for (let st = 0; st < 2; st++) {
          const sa = st * Math.PI + 0.35;
          const rg = ctx.createLinearGradient(Math.cos(sa) * cdR, Math.sin(sa) * cdR, Math.cos(sa + 0.6) * cdR, Math.sin(sa + 0.6) * cdR);
          rg.addColorStop(0, 'rgba(56, 189, 248, 0.45)'); rg.addColorStop(0.45, 'rgba(244, 114, 182, 0.38)'); rg.addColorStop(1, 'rgba(250, 204, 21, 0.42)');
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, cdR * 0.96, sa, sa + 0.65); ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = i === activeCd ? '#22d3ee' : 'rgba(255,255,255,0.32)';
        ctx.lineWidth = i === activeCd ? 2.2 : 1.2;
        ctx.beginPath(); ctx.arc(0, 0, cdR, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, cdR * 0.28, 0, Math.PI * 2); ctx.fillStyle = '#0f172a'; ctx.fill();
        ctx.beginPath(); ctx.arc(0, 0, cdR * 0.14, 0, Math.PI * 2); ctx.fillStyle = '#e2e8f0'; ctx.fill();
        ctx.restore();
      }
      const sledX = gx + (gw / 6) * (activeCd + 0.5), sledY = gy + gh * 0.40;
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath(); ctx.roundRect(sledX - 10, sledY - 4, 20, cdR + 18, 4); ctx.fill();
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(sledX, sledY + cdR * 0.45, 3, 0, Math.PI * 2); ctx.fill();
      this._drawBottomBar(ctx, gx + 14, gy + gh * 0.72, gw - 28, gh * 0.23, '#22d3ee', '#f472b6');
      drawOpticalGlassOverlay(ctx, gx, gy, gw, gh, 8, 0.10);
    } else if (mode === 'hifi8-luxman') {
      const vuW = rw * 0.39, vuH = rh * 0.44;
      this._drawAnalogVU(ctx, rx + rw * 0.045, ry + 54, vuW, vuH, this.vuL, this.vuPkL, '#f6edd9', '#dc2626', 'LEFT CHANNEL dB', true);
      this._drawAnalogVU(ctx, rx + rw * 0.565, ry + 54, vuW, vuH, this.vuR, this.vuPkR, '#f6edd9', '#dc2626', 'RIGHT CHANNEL dB', true);
      this._drawVacuumTube(ctx, rx + rw * 0.5, ry + 86, 26, 46, '255, 174, 72', this.energy);
      this._drawVacuumTube(ctx, rx + rw * 0.5, ry + 144, 26, 46, '255, 174, 72', this.energy);
      this._drawKnob(ctx, rx + rw * 0.08, ry + rh - 36, 18, -0.6, true);
      this._drawKnob(ctx, rx + rw * 0.92, ry + rh - 36, 18, 0.6, true);
      this._drawBottomBar(ctx, rx + rw * 0.14, ry + 54 + vuH + 14, rw * 0.72, rh - (54 + vuH + 30), '#f59e0b', '#dc2626');
    } else if (mode === 'hifi8-braun') {
      const gx = rx + 28, gy = ry + 56, gw = rw - 56, gh = rh - 82;
      ctx.fillStyle = '#0b0d11'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 6); ctx.fill();
      const cw = gw / 24;
      for (let i = 0; i < 24; i++) {
        const lit = Math.round(this.bands[i] * 14);
        const pk = Math.min(13, Math.round(this.peaks[i] * 14));
        for (let r = 0; r < 14; r++) {
          const on = r < lit || (r === pk && this.peaks[i] > 0.02);
          ctx.fillStyle = !on ? 'rgba(255,255,255,0.06)' : (r === pk ? '#ffffff' : (r >= 11 ? '#ef4444' : '#22c55e'));
          ctx.beginPath();
          ctx.arc(gx + i * cw + cw * 0.5, gy + gh - 24 - r * ((gh - 36) / 14), Math.min(5, cw * 0.28), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      drawOpticalGlassOverlay(ctx, gx, gy, gw, gh, 6, 0.08);
    }

    this._drawTintOverlay(ctx, rx, ry, rw, rh);
  }
}
