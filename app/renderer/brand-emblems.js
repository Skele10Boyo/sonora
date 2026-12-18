// Sonora v8.2.0 — True-to-Life Hardware Brand Emblems, Patina & Physical Surface Engine
// Pure mathematical geometric vector emblems + tactile physical surface textures:
//   - Authentic 1973 Yasuo Kuroki Clarendon slab-serif SONY vector wordmark (bracketed
//     serifs, high-contrast O vertical stress, asymmetrical Y arms) with silkscreen relief
//   - Accurate real-world Hi-Fi & Car Audio marques (Pioneer burgundy/silver, /////ALPINE,
//     McIntosh illuminated emerald glass, KENWOOD integrated crimson W-delta, Technics italic
//     geometric sans, clarion, DENON, Nakamichi N-mark, BLAUPUNKT enamel sapphire dot, etc.)
//   - Procedural brushed-metal scratches, Have Glass V RAM stealth texture, paper fibers,
//     settled lens dust, torqued hardware screws, and edge-rub anodize wear.

const _SURFACE_CANVASES = new Map();
const _CTX_PATTERNS = new WeakMap();

/**
 * Lazily generates & caches seamless tactile surface overlays (brushed metal with micro-scratches,
 * Have Glass V RAM skin, settled lens dust/microfiber scuffs, and fibrous rag/washi paper).
 * Zero per-frame allocations; safe in headless Node canvas mocks.
 */
export function getSurfacePattern(ctx, kind = 'brushed-obsidian') {
  if (!ctx || typeof ctx.createPattern !== 'function' || typeof document === 'undefined') return null;

  let ctxMap = _CTX_PATTERNS.get(ctx);
  if (ctxMap && ctxMap.has(kind)) return ctxMap.get(kind);

  let srcCanvas = _SURFACE_CANVASES.get(kind);
  if (!srcCanvas) {
    srcCanvas = _buildSurfaceCanvas(kind);
    if (!srcCanvas) return null;
    _SURFACE_CANVASES.set(kind, srcCanvas);
  }

  let pat = null;
  try {
    pat = ctx.createPattern(srcCanvas, 'repeat');
  } catch {
    return null;
  }
  if (!ctxMap) {
    ctxMap = new Map();
    _CTX_PATTERNS.set(ctx, ctxMap);
  }
  ctxMap.set(kind, pat);
  return pat;
}

function _lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s & 0xffff) / 65535;
  };
}

function _buildSurfaceCanvas(kind) {
  const c = document.createElement('canvas');
  const g = c.getContext?.('2d');
  if (!g) return null;

  if (kind === 'glass-dust') {
    c.width = 192;
    c.height = 192;
    const rnd = _lcg(88421);
    // Faint corner cleaning haze / finger smudge clouds
    for (let i = 0; i < 6; i++) {
      const sx = rnd() * 192;
      const sy = rnd() * 192;
      const sr = 22 + rnd() * 34;
      const gr = g.createRadialGradient(sx, sy, 2, sx, sy, sr);
      gr.addColorStop(0, 'rgba(235, 242, 252, 0.022)');
      gr.addColorStop(1, 'rgba(235, 242, 252, 0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(sx, sy, sr, 0, Math.PI * 2);
      g.fill();
    }
    // Fine settled airborne dust motes & lint fibers
    for (let i = 0; i < 42; i++) {
      const dx = rnd() * 192;
      const dy = rnd() * 192;
      const a = 0.04 + rnd() * 0.11;
      g.fillStyle = rnd() > 0.25 ? `rgba(235, 242, 250, ${a.toFixed(3)})` : `rgba(215, 200, 175, ${a.toFixed(3)})`;
      if (i % 7 === 0) {
        const ang = rnd() * Math.PI * 2;
        const len = 3 + rnd() * 5;
        g.strokeStyle = g.fillStyle;
        g.lineWidth = 0.55;
        g.beginPath();
        g.moveTo(dx, dy);
        g.quadraticCurveTo(dx + Math.cos(ang + 0.5) * len * 0.5, dy + Math.sin(ang + 0.5) * len * 0.5, dx + Math.cos(ang) * len, dy + Math.sin(ang) * len);
        g.stroke();
      } else {
        const sz = 0.5 + rnd() * 0.9;
        g.fillRect(dx, dy, sz, sz);
      }
    }
    // Ultra-fine circular/diagonal cleaning micro-scratches
    g.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    g.lineWidth = 0.45;
    for (let s = 0; s < 5; s++) {
      const x0 = rnd() * 192;
      const y0 = rnd() * 192;
      const ang = (rnd() - 0.5) * 1.4;
      const len = 18 + rnd() * 34;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
      g.stroke();
    }
    return c;
  }

  if (kind === 'paper-fiber') {
    c.width = 128;
    c.height = 128;
    const rnd = _lcg(31059);
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(128, 128);
      const d = img.data;
      for (let i = 0; i < 128 * 128; i++) {
        const n = rnd();
        const warm = n > 0.5;
        const idx = i * 4;
        d[idx] = warm ? 245 : 68;
        d[idx + 1] = warm ? 236 : 54;
        d[idx + 2] = warm ? 216 : 38;
        d[idx + 3] = ((Math.abs(n - 0.5) * 2) * 26) | 0;
      }
      g.putImageData(img, 0, 0);
    }
    // Mulberry / cotton rag paper fibers + tiny mineral flecks
    for (let f = 0; f < 46; f++) {
      const fx = rnd() * 128;
      const fy = rnd() * 128;
      const a = rnd() * Math.PI * 2;
      const len = 6 + rnd() * 16;
      g.strokeStyle = f % 3 === 0 ? 'rgba(92, 68, 40, 0.075)' : 'rgba(255, 248, 232, 0.09)';
      g.lineWidth = 0.55;
      g.beginPath();
      g.moveTo(fx, fy);
      g.quadraticCurveTo(fx + Math.cos(a + 0.4) * len * 0.5, fy + Math.sin(a + 0.4) * len * 0.5, fx + Math.cos(a) * len, fy + Math.sin(a) * len);
      g.stroke();
    }
    return c;
  }

  if (kind === 'ram-stealth') {
    c.width = 128;
    c.height = 128;
    const rnd = _lcg(22091);
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(128, 128);
      const d = img.data;
      for (let y = 0; y < 128; y++) {
        let streak = 0;
        for (let x = 0; x < 128; x++) {
          streak = streak * 0.86 + (rnd() - 0.5) * 18;
          const mottling = Math.sin(x * 0.09 + y * 0.06) * 5 + Math.cos(x * 0.14 - y * 0.11) * 4;
          const n = streak + mottling + (rnd() - 0.5) * 9;
          const idx = (y * 128 + x) * 4;
          d[idx] = Math.max(0, Math.min(255, (140 + n) | 0));
          d[idx + 1] = Math.max(0, Math.min(255, (148 + n) | 0));
          d[idx + 2] = Math.max(0, Math.min(255, (162 + n * 1.04) | 0));
          d[idx + 3] = Math.max(8, Math.min(54, (24 + Math.abs(n) * 1.4) | 0));
        }
      }
      g.putImageData(img, 0, 0);
    }
    // Faint airflow grime wisps (horizontal right-to-left aft wake)
    g.strokeStyle = 'rgba(10, 14, 22, 0.10)';
    g.lineWidth = 0.7;
    for (let i = 0; i < 18; i++) {
      const sx = rnd() * 128;
      const sy = rnd() * 128;
      const len = 14 + rnd() * 28;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx - len, sy + (rnd() - 0.5) * 1.5);
      g.stroke();
    }
    return c;
  }

  // Brushed anodized aluminum with organic hairline scratches & subtle patina
  c.width = 256;
  c.height = 64;
  const rnd = _lcg(kind.length * 4099 + kind.charCodeAt(8));
  const isLight = kind === 'brushed-silver' || kind === 'brushed-champagne';
  const amp = isLight ? 14 : 9;
  if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
    const img = g.createImageData(256, 64);
    const d = img.data;
    for (let y = 0; y < 64; y++) {
      const rowBias = (rnd() - 0.5) * amp;
      let streak = 0;
      for (let x = 0; x < 256; x++) {
        streak = streak * 0.90 + (rnd() - 0.5) * amp * 0.85;
        const v = rowBias + streak;
        const idx = (y * 256 + x) * 4;
        if (v >= 0) {
          d[idx] = 248; d[idx + 1] = 250; d[idx + 2] = 255;
          d[idx + 3] = Math.min(34, (v * (isLight ? 2.1 : 1.4)) | 0);
        } else {
          d[idx] = 6; d[idx + 1] = 8; d[idx + 2] = 12;
          d[idx + 3] = Math.min(32, (-v * (isLight ? 1.8 : 1.6)) | 0);
        }
      }
    }
    g.putImageData(img, 0, 0);
  }
  // Organic irregular rack/fingernail micro-scuffs (non-periodic)
  for (let s = 0; s < 14; s++) {
    const sx = rnd() * 256;
    const sy = rnd() * 64;
    const len = 10 + rnd() * 44;
    const dy = (rnd() - 0.5) * 2.2;
    g.strokeStyle = s % 3 === 0
      ? (isLight ? 'rgba(30, 38, 50, 0.08)' : 'rgba(220, 232, 248, 0.055)')
      : (isLight ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.10)');
    g.lineWidth = 0.5;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + len, sy + dy);
    g.stroke();
  }
  return c;
}

/**
 * Authentic 1973 Yasuo Kuroki SONY Clarendon Slab-Serif Geometry
 * Normalized space: 1080 x 200 (ratio ~ 5.38 : 1 with authentic Sony letterspacing).
 */
function buildSonyVectorPath(ctx) {
  // 1. 'S' (x: 4..216) — Compact top bowl, wide bottom bowl, bracketed horizontal slab serifs
  ctx.moveTo(202, 10);
  ctx.lineTo(202, 62);
  ctx.lineTo(176, 62);
  ctx.bezierCurveTo(174, 34, 148, 22, 108, 22);
  ctx.bezierCurveTo(68, 22, 49, 34, 49, 51);
  ctx.bezierCurveTo(49, 69, 69, 76, 122, 83);
  ctx.bezierCurveTo(182, 91, 214, 108, 214, 144);
  ctx.bezierCurveTo(214, 180, 176, 198, 112, 198);
  ctx.bezierCurveTo(75, 198, 50, 189, 34, 176);
  ctx.bezierCurveTo(28, 180, 26, 185, 25, 192);
  ctx.lineTo(6, 192);
  ctx.lineTo(6, 134);
  ctx.lineTo(31, 134);
  ctx.bezierCurveTo(35, 166, 66, 178, 110, 178);
  ctx.bezierCurveTo(150, 178, 173, 166, 173, 147);
  ctx.bezierCurveTo(173, 128, 150, 120, 98, 113);
  ctx.bezierCurveTo(40, 105, 10, 88, 10, 53);
  ctx.bezierCurveTo(10, 18, 48, 2, 108, 2);
  ctx.bezierCurveTo(140, 2, 163, 10, 178, 20);
  ctx.bezierCurveTo(182, 16, 184, 13, 185, 10);
  ctx.closePath();

  // 2. 'O' (x: 266..518) — High-contrast Clarendon vertical walls, thin top/bottom arches
  ctx.moveTo(392, 2);
  ctx.bezierCurveTo(470, 2, 518, 41, 518, 100);
  ctx.bezierCurveTo(518, 159, 470, 198, 392, 198);
  ctx.bezierCurveTo(314, 198, 266, 159, 266, 100);
  ctx.bezierCurveTo(266, 41, 314, 2, 392, 2);
  ctx.closePath();
  // Inner counter cutout (thick left/right ~56, thin top/bottom ~21)
  ctx.moveTo(392, 23);
  ctx.bezierCurveTo(343, 23, 322, 53, 322, 100);
  ctx.bezierCurveTo(322, 147, 343, 177, 392, 177);
  ctx.bezierCurveTo(441, 177, 462, 147, 462, 100);
  ctx.bezierCurveTo(462, 53, 441, 23, 392, 23);
  ctx.closePath();

  // 3. 'N' (x: 562..786) — Bracketed bilateral slab serifs, slender vertical stems, heavy diagonal
  ctx.moveTo(562, 6);
  ctx.lineTo(638, 6);
  ctx.lineTo(732, 140);
  ctx.lineTo(732, 34);
  ctx.bezierCurveTo(732, 27, 725, 25, 704, 25);
  ctx.lineTo(704, 6);
  ctx.lineTo(786, 6);
  ctx.lineTo(786, 25);
  ctx.bezierCurveTo(767, 25, 761, 27, 761, 34);
  ctx.lineTo(761, 194);
  ctx.lineTo(726, 194);
  ctx.lineTo(621, 44);
  ctx.lineTo(621, 166);
  ctx.bezierCurveTo(621, 173, 628, 175, 648, 175);
  ctx.lineTo(648, 194);
  ctx.lineTo(562, 194);
  ctx.lineTo(562, 175);
  ctx.bezierCurveTo(584, 175, 591, 173, 591, 166);
  ctx.lineTo(591, 34);
  ctx.bezierCurveTo(591, 27, 584, 25, 562, 25);
  ctx.closePath();

  // 4. 'Y' (x: 822..1074) — Asymmetric Clarendon Y (heavy left arm, lighter right arm, bracketed serifs)
  ctx.moveTo(822, 6);
  ctx.lineTo(924, 6);
  ctx.lineTo(924, 25);
  ctx.bezierCurveTo(906, 25, 902, 28, 908, 37);
  ctx.lineTo(955, 102);
  ctx.lineTo(1001, 37);
  ctx.bezierCurveTo(1007, 28, 1003, 25, 982, 25);
  ctx.lineTo(982, 6);
  ctx.lineTo(1074, 6);
  ctx.lineTo(1074, 25);
  ctx.bezierCurveTo(1053, 25, 1044, 28, 1034, 41);
  ctx.lineTo(973, 122);
  ctx.lineTo(973, 166);
  ctx.bezierCurveTo(973, 173, 981, 175, 1004, 175);
  ctx.lineTo(1004, 194);
  ctx.lineTo(894, 194);
  ctx.lineTo(894, 175);
  ctx.bezierCurveTo(918, 175, 926, 173, 926, 166);
  ctx.lineTo(926, 122);
  ctx.lineTo(860, 39);
  ctx.bezierCurveTo(850, 28, 841, 25, 822, 25);
  ctx.closePath();
}

/**
 * Draws an authentic silkscreened or machined SONY Clarendon wordmark
 * matching physical Hi-Fi / Car Audio fascia printing (no exaggerated chrome outlines).
 */
export function drawSonyLogo(ctx, x, y, height = 14, opts = {}) {
  const align = opts.align || 'left';
  const finish = opts.finish || 'chrome';
  const plate = !!opts.plate;
  const h = Math.max(7, height);
  // 1080 : 200 normalized ratio => 5.38 : 1
  const totalW = h * 5.38;
  const startX = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
  const topY = y - h * 0.84;
  const sx = totalW / 1080;
  const sy = h / 200;

  ctx.save();

  if (plate) {
    const padX = h * 0.38;
    const padY = h * 0.22;
    const px = startX - padX;
    const py = topY - padY;
    const pw = totalW + padX * 2;
    const ph = h + padY * 2;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, Math.max(2, h * 0.14));
    ctx.fillStyle = finish === 'copper' || finish === 'gold' ? '#18120c' : '#101319';
    ctx.fill();
    ctx.lineWidth = Math.max(0.75, h * 0.055);
    ctx.strokeStyle = finish === 'copper' || finish === 'gold' ? 'rgba(218, 170, 96, 0.36)' : 'rgba(215, 224, 238, 0.22)';
    ctx.stroke();
  }

  // Natural matte-satin metallic ink gradient in local 0..200 space
  const grad = ctx.createLinearGradient(0, 0, 0, 200);
  if (finish === 'copper') {
    grad.addColorStop(0.0, '#edd0ac');
    grad.addColorStop(0.50, '#c88c52');
    grad.addColorStop(1.0, '#9a6432');
  } else if (finish === 'gold') {
    grad.addColorStop(0.0, '#f4df9e');
    grad.addColorStop(0.50, '#d2ae56');
    grad.addColorStop(1.0, '#a68030');
  } else if (finish === 'white') {
    grad.addColorStop(0.0, '#f4f6f9');
    grad.addColorStop(1.0, '#d0d7e2');
  } else if (finish === 'obsidian') {
    grad.addColorStop(0.0, '#232934');
    grad.addColorStop(0.55, '#12161d');
    grad.addColorStop(1.0, '#191e28');
  } else {
    // Authentic satin-silver silkscreen / brushed metal ink
    grad.addColorStop(0.0, '#edf1f7');
    grad.addColorStop(0.45, '#cfd6e2');
    grad.addColorStop(0.55, '#bcc4d2');
    grad.addColorStop(1.0, '#dce2ec');
  }

  const renderVectorPass = (ox, oy, fill) => {
    ctx.save();
    ctx.translate(startX + ox, topY + oy);
    ctx.scale(sx, sy);
    ctx.beginPath();
    buildSonyVectorPath(ctx);
    ctx.fillStyle = fill;
    ctx.fill('evenodd');
    ctx.restore();
  };

  if (finish === 'obsidian') {
    // Subtle substrate rim catchlight below + crisp recessed dark print
    renderVectorPass(0, Math.max(0.45, h * 0.042), 'rgba(255, 255, 255, 0.26)');
    renderVectorPass(0, 0, grad);
  } else {
    // Subtle micro-emboss shadow directly beneath letterforms + satin ink face
    renderVectorPass(0, Math.max(0.5, h * 0.045), 'rgba(0, 0, 0, 0.58)');
    renderVectorPass(0, 0, grad);
    renderVectorPass(0, -Math.max(0.25, h * 0.02), 'rgba(255, 255, 255, 0.16)');
  }

  ctx.restore();
}

/**
 * Draws a restrained, authentic gold SONY ES ("Extremely High Standard") ingot badge.
 */
export function drawSonyEsBadge(ctx, x, y, height = 14, opts = {}) {
  const h = Math.max(10, height);
  const w = h * 2.12;
  const r = Math.max(1.5, h * 0.12);
  const finish = opts.finish || 'gold';
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  if (finish === 'silver') {
    bg.addColorStop(0, '#2a303a');
    bg.addColorStop(1, '#141820');
  } else {
    bg.addColorStop(0, '#2c2214');
    bg.addColorStop(0.5, '#19130b');
    bg.addColorStop(1, '#312515');
  }
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = finish === 'silver' ? 'rgba(203, 213, 225, 0.45)' : 'rgba(218, 178, 98, 0.56)';
  ctx.stroke();

  const tg = ctx.createLinearGradient(x, y + 2, x, y + h - 2);
  tg.addColorStop(0, '#f7e6ad');
  tg.addColorStop(0.5, '#d9b15a');
  tg.addColorStop(1, '#9e7828');
  ctx.font = `700 ${(h * 0.70).toFixed(1)}px "Georgia", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  ctx.fillText('ES', x + w * 0.5, y + h * 0.54 + 0.5);
  ctx.fillStyle = tg;
  ctx.fillText('ES', x + w * 0.5, y + h * 0.54);
  ctx.restore();
}

/**
 * Draws true-to-life real-world hardware & automotive brand badges (no toy clip-art styling).
 */
export function drawHardwareEmblem(ctx, brand, x, y, height = 12, opts = {}) {
  const b = (brand || '').toUpperCase().replace(/[^A-Z0-9&]/g, '');
  if (b === 'SONY') {
    drawSonyLogo(ctx, x, y, height, opts);
    return;
  }

  const align = opts.align || 'left';
  const finish = opts.finish || 'chrome';
  const h = Math.max(7, height);

  ctx.save();
  ctx.textBaseline = 'alphabetic';

  const makeInk = (fx, fy, fh, customFinish = finish) => {
    const g = ctx.createLinearGradient(fx, fy - fh, fx, fy + fh * 0.15);
    if (customFinish === 'gold' || b === 'ACCUPHASE') {
      g.addColorStop(0, '#f3df9e');
      g.addColorStop(0.55, '#cfa852');
      g.addColorStop(1, '#9e7726');
    } else if (customFinish === 'emerald' || b === 'MCINTOSH') {
      g.addColorStop(0, '#8ff7c0');
      g.addColorStop(0.5, '#1fe37f');
      g.addColorStop(1, '#09964f');
    } else if (customFinish === 'copper') {
      g.addColorStop(0, '#efd2af');
      g.addColorStop(0.55, '#c4864c');
      g.addColorStop(1, '#8c5526');
    } else if (customFinish === 'amber') {
      g.addColorStop(0, '#fde2a4');
      g.addColorStop(0.55, '#f2953a');
      g.addColorStop(1, '#b85312');
    } else if (customFinish === 'cyan') {
      g.addColorStop(0, '#dff5ff');
      g.addColorStop(0.55, '#38bdf8');
      g.addColorStop(1, '#0284c7');
    } else if (customFinish === 'obsidian') {
      g.addColorStop(0, '#222832');
      g.addColorStop(0.55, '#10141b');
      g.addColorStop(1, '#1a202a');
    } else {
      g.addColorStop(0, '#eef2f7');
      g.addColorStop(0.5, '#cbd3e0');
      g.addColorStop(1, '#b5bfd0');
    }
    return g;
  };

  // KENWOOD: authentic wide geometric lettering with crimson delta integrated inside the 'W' peak
  if (b === 'KENWOOD') {
    ctx.font = `italic 900 ${h}px "Arial Black", "Inter", system-ui, sans-serif`;
    const p1 = 'KEN';
    const p2 = 'OOD';
    const w1 = ctx.measureText(p1).width;
    const ww = h * 1.14;
    const w2 = ctx.measureText(p2).width;
    const totalW = w1 + ww + w2;
    const sx = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
    const ink = makeInk(sx, y, h);
    ctx.textAlign = 'left';

    ctx.fillStyle = finish === 'obsidian' ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.65)';
    ctx.fillText(p1, sx, y + Math.max(0.5, h * 0.05));
    ctx.fillText(p2, sx + w1 + ww, y + Math.max(0.5, h * 0.05));
    ctx.fillStyle = ink;
    ctx.fillText(p1, sx, y);
    ctx.fillText(p2, sx + w1 + ww, y);

    // Custom vector 'W' with signature crimson inverted-V triangle inside center peak
    const wx = sx + w1 + h * 0.04;
    const wyTop = y - h * 0.72;
    const wyBot = y;
    const wyMid = y - h * 0.24;
    const sl = h * 0.14;
    ctx.strokeStyle = finish === 'obsidian' ? '#12161d' : '#dce3ed';
    ctx.lineWidth = Math.max(1.5, h * 0.18);
    ctx.lineJoin = 'bevel';
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(wx + sl, wyTop);
    ctx.lineTo(wx + ww * 0.24, wyBot - h * 0.08);
    ctx.lineTo(wx + ww * 0.50 + sl * 0.4, wyMid);
    ctx.lineTo(wx + ww * 0.72, wyBot - h * 0.08);
    ctx.lineTo(wx + ww * 0.94 + sl * 0.7, wyTop);
    ctx.stroke();

    // Signature crimson inverted delta directly above/inside center peak
    const dx = wx + ww * 0.50 + sl * 0.55;
    const dyTop = wyTop - h * 0.04;
    const dw = h * 0.28;
    const dh = h * 0.30;
    ctx.fillStyle = finish === 'copper' ? '#d48748' : '#d91c24';
    ctx.beginPath();
    ctx.moveTo(dx - dw, dyTop);
    ctx.lineTo(dx + dw, dyTop);
    ctx.lineTo(dx - dw * 0.14, dyTop + dh);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    return;
  }

  let fontFamily = '"Inter", "Segoe UI", system-ui, sans-serif';
  let weight = '800';
  let italic = '';

  if (b === 'MCINTOSH') {
    fontFamily = '"Georgia", "Times New Roman", serif';
    italic = '';
    weight = '700';
  } else if (b === 'LUXMAN' || b === 'REVOX') {
    fontFamily = '"Georgia", "Times New Roman", serif';
    weight = '700';
  } else if (b === 'TECHNICS') {
    fontFamily = '"Arial Black", "Inter", system-ui, sans-serif';
    italic = 'italic ';
    weight = '900';
  } else if (b === 'ALPINE' || b === 'CARROZZERIA' || b === 'AUDIOCONTROL' || b === 'JVC') {
    fontFamily = '"Inter", "Segoe UI", system-ui, sans-serif';
    italic = 'italic ';
    weight = '900';
  } else if (b === 'PIONEER') {
    fontFamily = '"Trebuchet MS", "Inter", system-ui, sans-serif';
    weight = '800';
  } else if (b === 'CLARION') {
    fontFamily = '"Inter", "Segoe UI", system-ui, sans-serif';
    weight = '900';
  } else if (b === 'NAKAMICHI' || b === 'ACCUPHASE' || b === 'NAGRA' || b === 'STUDER') {
    fontFamily = '"Georgia", serif';
    weight = '700';
  } else if (b === 'DENON' || b === 'BLAUPUNKT' || b === 'PANASONIC' || b === 'ECLIPSE' || b === 'BRAUN') {
    fontFamily = '"Inter", "Segoe UI", system-ui, sans-serif';
    weight = '900';
  }

  const displayText = b === 'ALPINE' ? 'ALPINE'
    : b === 'PIONEER' ? 'Pioneer'
    : b === 'CLARION' ? 'clarion'
    : b === 'MCINTOSH' ? 'McIntosh'
    : b === 'NAKAMICHI' ? 'Nakamichi'
    : b === 'TECHNICS' ? 'Technics'
    : b === 'ACCUPHASE' ? 'Accuphase'
    : b === 'PANASONIC' ? 'Panasonic'
    : brand;

  ctx.font = `${italic}${weight} ${h}px ${fontFamily}`;
  const textW = ctx.measureText(displayText).width;

  const hasAlpineSlashes = b === 'ALPINE';
  const hasBlaupunktDot = b === 'BLAUPUNKT';
  const hasNakamichiMark = b === 'NAKAMICHI';
  const badgePrefixW = hasAlpineSlashes ? (h * (0.28 * 5 + 0.18))
    : hasBlaupunktDot ? (h * 0.90)
    : hasNakamichiMark ? (h * 1.10)
    : 0;
  const totalW = badgePrefixW + textW;
  const startX = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
  const drawX = startX + badgePrefixW;

  // Authentic /////ALPINE: 5 tight 23-deg brushed satin parallelograms matching wordmark ink
  if (hasAlpineSlashes) {
    const slashW = h * 0.16;
    const gap = h * 0.095;
    const slant = h * 0.30;
    const top = y - h * 0.72;
    ctx.fillStyle = finish === 'obsidian' ? '#161b22' : '#dfe6ef';
    for (let i = 0; i < 5; i++) {
      const sx = startX + i * (slashW + gap);
      ctx.beginPath();
      ctx.moveTo(sx + slant, top);
      ctx.lineTo(sx + slant + slashW, top);
      ctx.lineTo(sx + slashW, y);
      ctx.lineTo(sx, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Blaupunkt enameled cobalt-blue dot in machined bezel ring
  if (hasBlaupunktDot) {
    const dx = startX + h * 0.34;
    const dy = y - h * 0.36;
    const dr = h * 0.31;
    ctx.fillStyle = '#0b1018';
    ctx.beginPath(); ctx.arc(dx, dy, dr * 1.14, 0, Math.PI * 2); ctx.fill();
    const dg = ctx.createRadialGradient(dx - dr * 0.32, dy - dr * 0.32, dr * 0.06, dx, dy, dr);
    dg.addColorStop(0, '#93c5fd');
    dg.addColorStop(0.32, '#1d4ed8');
    dg.addColorStop(1, '#0c1f5c');
    ctx.fillStyle = dg;
    ctx.beginPath(); ctx.arc(dx, dy, dr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = Math.max(0.5, h * 0.045); ctx.stroke();
  }

  // Nakamichi iconic stepped geometric 'N' mark
  if (hasNakamichiMark) {
    const nx = startX + h * 0.05;
    const ny = y - h * 0.72;
    const nh = h * 0.72;
    const nw = h * 0.78;
    ctx.fillStyle = finish === 'obsidian' ? '#161b22' : '#dfe5ee';
    ctx.fillRect(nx, ny, nw * 0.19, nh);
    ctx.fillRect(nx + nw * 0.40, ny + nh * 0.14, nw * 0.19, nh * 0.72);
    ctx.fillRect(nx + nw * 0.81, ny, nw * 0.19, nh);
    ctx.fillRect(nx, ny + nh * 0.41, nw, nh * 0.18);
  }

  ctx.textAlign = 'left';
  // True Pioneer signature burgundy on light metal (or clean satin aluminum on dark fascia)
  let fillInk = makeInk(drawX, y, h);
  if (b === 'PIONEER' && finish === 'obsidian') {
    const pg = ctx.createLinearGradient(drawX, y - h, drawX, y);
    pg.addColorStop(0, '#b91c34');
    pg.addColorStop(1, '#881124');
    fillInk = pg;
  }

  // Subtle emerald backlit glass bloom specifically for McIntosh glass faceplates
  if (b === 'MCINTOSH') {
    ctx.fillStyle = 'rgba(24, 224, 124, 0.24)';
    ctx.fillText(displayText, drawX - 0.5, y);
    ctx.fillText(displayText, drawX + 0.5, y);
  }

  // Restrained physical contact shadow / substrate rim
  ctx.fillStyle = finish === 'obsidian' ? 'rgba(255, 255, 255, 0.26)' : 'rgba(0, 0, 0, 0.65)';
  ctx.fillText(displayText, drawX, y + Math.max(0.5, h * 0.05));
  ctx.fillStyle = fillInk;
  ctx.fillText(displayText, drawX, y);

  ctx.restore();
}

/**
 * Draws a machined recessed hex/torx chassis screw with natural varied drive rotation & counterbore patina.
 */
export function drawChassisScrew(ctx, cx, cy, r = 5, finish = 'dark') {
  ctx.save();
  // Dark counterbore recess & grime ring
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fill();

  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  if (finish === 'gold' || finish === 'brass') {
    g.addColorStop(0, '#f0d890');
    g.addColorStop(0.5, '#b0822a');
    g.addColorStop(1, '#46300c');
  } else if (finish === 'silver') {
    g.addColorStop(0, '#e6ecf4');
    g.addColorStop(0.5, '#8e98a8');
    g.addColorStop(1, '#363c46');
  } else {
    g.addColorStop(0, '#525a68');
    g.addColorStop(0.5, '#22262e');
    g.addColorStop(1, '#0b0d11');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();

  // Deterministic per-screw installation angle so bolts never look copy-pasted
  const baseAngle = ((Math.sin(cx * 0.137 + cy * 0.271) * 1.9) + 0.4);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + baseAngle;
    const px = cx + Math.cos(a) * r * 0.48;
    const py = cy + Math.sin(a) * r * 0.48;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#06080b';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.19)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a physically realistic brushed aluminum faceplate with organic grain,
 * faint micro-scratches, chamfer edge-rub wear, and torqued hardware screws.
 */
export function drawMachinedChassis(ctx, x, y, w, h, opts = {}) {
  const r = opts.radius ?? 8;
  const finish = opts.finish || 'obsidian';
  ctx.save();

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (finish === 'silver') {
    g.addColorStop(0, '#d9dfe9');
    g.addColorStop(0.20, '#bcc4d2');
    g.addColorStop(0.52, '#a7b0c0');
    g.addColorStop(0.86, '#8b94a5');
    g.addColorStop(1, '#6f7888');
  } else if (finish === 'champagne') {
    g.addColorStop(0, '#e4d1a6');
    g.addColorStop(0.24, '#c8b07e');
    g.addColorStop(0.58, '#b29864');
    g.addColorStop(1, '#866e40');
  } else if (finish === 'copper') {
    g.addColorStop(0, '#462b1c');
    g.addColorStop(0.22, '#2b1910');
    g.addColorStop(0.82, '#180e09');
    g.addColorStop(1, '#2f1c12');
  } else if (finish === 'pultec') {
    g.addColorStop(0, '#314052');
    g.addColorStop(0.24, '#232e3d');
    g.addColorStop(0.85, '#171f2a');
    g.addColorStop(1, '#243142');
  } else if (finish === 'neve') {
    g.addColorStop(0, '#334558');
    g.addColorStop(0.24, '#233241');
    g.addColorStop(0.85, '#19242f');
    g.addColorStop(1, '#273747');
  } else {
    g.addColorStop(0, '#21262f');
    g.addColorStop(0.14, '#151920');
    g.addColorStop(0.88, '#0e1116');
    g.addColorStop(1, '#1b2028');
  }
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  ctx.clip();
  // Organic anisotropic brushed metal + hairline micro-scratches (replaces synthetic repeating stripes)
  const pat = getSurfacePattern(ctx, `brushed-${finish}`);
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(x, y, w, h);
  }

  // Subtle ambient wear patina along top edge & chamfer highlight
  const topHighlight = ctx.createLinearGradient(x, y, x + w, y);
  topHighlight.addColorStop(0, 'rgba(255,255,255,0.08)');
  topHighlight.addColorStop(0.25, 'rgba(255,255,255,0.24)');
  topHighlight.addColorStop(0.72, 'rgba(255,255,255,0.16)');
  topHighlight.addColorStop(1, 'rgba(255,255,255,0.06)');
  ctx.fillStyle = topHighlight;
  ctx.fillRect(x, y, w, 1.5);

  // Subtle bare-aluminum micro edge wear at chamfered bottom corners
  const wearG = ctx.createLinearGradient(x, y + h - 4, x + w, y + h);
  wearG.addColorStop(0, 'rgba(220, 228, 240, 0.14)');
  wearG.addColorStop(0.08, 'rgba(0, 0, 0, 0)');
  wearG.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
  wearG.addColorStop(1, 'rgba(220, 228, 240, 0.12)');
  ctx.fillStyle = wearG;
  ctx.fillRect(x, y + h - 3, w, 3);
  ctx.restore();

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.strokeStyle = finish === 'copper' ? 'rgba(216,148,88,0.34)' : 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (opts.screws) {
    const m = Math.min(14, Math.max(9, Math.min(w, h) * 0.045));
    const sr = Math.min(5, Math.max(3.2, m * 0.34));
    const sf = finish === 'champagne' ? 'gold' : finish === 'silver' ? 'silver' : 'dark';
    drawChassisScrew(ctx, x + m, y + m, sr, sf);
    drawChassisScrew(ctx, x + w - m, y + m, sr, sf);
    drawChassisScrew(ctx, x + m, y + h - m, sr, sf);
    drawChassisScrew(ctx, x + w - m, y + h - m, sr, sf);
  }
  ctx.restore();
}

/**
 * Draws a physical smoked-glass display lens with soft curved room reflections,
 * recessed top overhang shadow, and subtle airborne dust/microfiber scuffs.
 */
export function drawOpticalGlassOverlay(ctx, x, y, w, h, r = 4, intensity = 0.09) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();

  // Top internal bezel drop shadow
  const topShd = ctx.createLinearGradient(x, y, x, y + Math.min(18, h * 0.18));
  topShd.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  topShd.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topShd;
  ctx.fillRect(x, y, w, Math.min(18, h * 0.18));

  // Soft graduated glass reflections (no harsh triangular discontinuity)
  const sheen = ctx.createLinearGradient(x, y, x + w * 0.65, y + h);
  sheen.addColorStop(0, `rgba(255, 255, 255, ${(intensity * 1.15).toFixed(3)})`);
  sheen.addColorStop(0.28, `rgba(220, 236, 255, ${(intensity * 0.38).toFixed(3)})`);
  sheen.addColorStop(0.58, `rgba(220, 236, 255, ${(intensity * 0.06).toFixed(3)})`);
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);

  // Subtle settled dust motes & micro-scuffs across glass lens
  const dust = getSurfacePattern(ctx, 'glass-dust');
  if (dust) {
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = dust;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.62)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

/**
 * Computes a responsive, distortion-free chassis rectangle that expands gracefully
 * on ultrawide monitors (21:9, 32:9) and shrinks cleanly on 4:3 or portrait screens
 * without any visual fidelity loss, leaving balanced breathing room for the ambient backdrop.
 */
export function computeAdaptiveDeckRect(w, h, opts = {}) {
  const maxAspect = opts.maxAspect ?? 2.65;
  const minPad = opts.minPad ?? Math.max(18, Math.min(w, h) * 0.045);
  const availW = Math.max(240, w - minPad * 2);
  const availH = Math.max(180, h - minPad * 2);

  let rw = availW;
  let rh = availH;

  if (rw / rh > maxAspect) {
    rw = Math.min(availW, rh * maxAspect);
  }
  const rx = (w - rw) * 0.5;
  const ry = (h - rh) * 0.5;
  return { rx, ry, rw, rh };
}

/**
 * Draws a soft multi-layered ambient occlusion shadow beneath a floating hardware chassis
 * so it sits naturally above the Gemini chromatic orb backdrop.
 */
export function drawChassisShadow(ctx, x, y, w, h, r = 10) {
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.roundRect(x - 6, y + 10, w + 12, h + 10, r + 6);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.roundRect(x - 2, y + 4, w + 4, h + 5, r + 2);
  ctx.fill();
  ctx.restore();
}
