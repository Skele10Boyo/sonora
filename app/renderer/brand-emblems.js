// Sonora — True-to-Life Hardware Brand Emblems, Patina & Physical Surface Engine
// Pure mathematical geometric vector emblems + tactile physical surface textures:
//   - Authentic 1973 Yasuo Kuroki Clarendon slab-serif SONY vector wordmark (exact 5.52:1
//     proportions, high-contrast squat O, bracketed serifs, asymmetrical Y) + tilted serif ES ingot
//   - True geometric replicas for BRAUN (elevated-arch A), Pioneer (Omega tuning-fork mark),
//     /////ALPINE, McIntosh (fiber-optic emerald glass Gothic-serif), KENWOOD (crimson W-delta),
//     Technics, Nakamichi, BLAUPUNKT (sapphire enamel dot), SSL, Accuphase, DENON, clarion, etc.
//   - Procedural brushed-metal micro-scratches, wrinkle-enamel steel, Have Glass V RAM stealth skin,
//     paper fibers, settled glass dust/microfiber scuffs, torqued hex screws, and weathering streaks.

const _SURFACE_CANVASES = new Map();
const _CTX_PATTERNS = new WeakMap();

/**
 * Lazily generates & caches seamless tactile surface overlays:
 *   - 'brushed-obsidian' | 'brushed-silver' | 'brushed-champagne' | 'brushed-copper' | ...
 *   - 'wrinkle-coat'  (vintage avionics & studio crinkle-enamel steel)
 *   - 'ram-stealth'   (Have Glass V radar-absorbent metallic mottling & airflow grime)
 *   - 'glass-dust'    (settled airborne dust, lint fibers, and microfiber haze)
 *   - 'paper-fiber'   (mulberry / cotton rag paper grain)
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

  const drawWrappedStroke = (w, h, fn) => {
    for (let ox = -w; ox <= w; ox += w) {
      for (let oy = -h; oy <= h; oy += h) {
        g.save();
        g.translate(ox, oy);
        fn();
        g.restore();
      }
    }
  };

  if (kind === 'glass-dust') {
    // Large 384x384 toroidal-seamless dust & fine micro-scuff overlay (ZERO visible tile edges)
    const W = 384, H = 384;
    c.width = W;
    c.height = H;
    const rnd = _lcg(88421);

    // Subtle toroidal-wrapped airborne dust motes & tiny lint wisps (no bright clipped smudge circles)
    for (let i = 0; i < 64; i++) {
      const dx = rnd() * W;
      const dy = rnd() * H;
      const a = 0.025 + rnd() * 0.065;
      const col = rnd() > 0.30
        ? `rgba(240, 236, 226, ${a.toFixed(3)})`
        : `rgba(216, 198, 168, ${a.toFixed(3)})`;
      if (i % 7 === 0) {
        const ang = rnd() * Math.PI * 2;
        const len = 3 + rnd() * 6;
        g.strokeStyle = col;
        g.lineWidth = 0.5;
        drawWrappedStroke(W, H, () => {
          g.beginPath();
          g.moveTo(dx, dy);
          g.quadraticCurveTo(
            dx + Math.cos(ang + 0.55) * len * 0.5,
            dy + Math.sin(ang + 0.55) * len * 0.5,
            dx + Math.cos(ang) * len,
            dy + Math.sin(ang) * len
          );
          g.stroke();
        });
      } else {
        const sz = 0.5 + rnd() * 0.9;
        g.fillStyle = col;
        g.fillRect(dx, dy, sz, sz);
      }
    }
    // Ultra-delicate wrapped microfiber hairline scratches
    g.strokeStyle = 'rgba(255, 250, 240, 0.032)';
    g.lineWidth = 0.4;
    for (let s = 0; s < 6; s++) {
      const x0 = rnd() * W;
      const y0 = rnd() * H;
      const ang = (rnd() - 0.5) * 1.4;
      const len = 18 + rnd() * 34;
      drawWrappedStroke(W, H, () => {
        g.beginPath();
        g.moveTo(x0, y0);
        g.quadraticCurveTo(
          x0 + Math.cos(ang + 0.12) * len * 0.5,
          y0 + Math.sin(ang + 0.12) * len * 0.5,
          x0 + Math.cos(ang) * len,
          y0 + Math.sin(ang) * len
        );
        g.stroke();
      });
    }
    return c;
  }

  if (kind === 'wrinkle-coat') {
    // Strictly periodic 128x128 crinkle-enamel steel texture (integer cycle frequencies -> zero seams)
    const S = 128;
    c.width = S;
    c.height = S;
    const rnd = _lcg(73109);
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      const tau = (Math.PI * 2) / S;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const ridge =
            Math.sin(x * tau * 17 + Math.cos(y * tau * 13) * 1.9) *
            Math.cos(y * tau * 15 + Math.sin(x * tau * 11) * 1.7);
          const grit = (rnd() - 0.5) * 0.75;
          const v = ridge * 0.52 + grit * 0.48;
          const idx = (y * S + x) * 4;
          if (v > 0) {
            d[idx] = 225; d[idx + 1] = 222; d[idx + 2] = 216;
            d[idx + 3] = Math.min(24, (v * 22) | 0);
          } else {
            d[idx] = 4; d[idx + 1] = 4; d[idx + 2] = 5;
            d[idx + 3] = Math.min(34, (-v * 32) | 0);
          }
        }
      }
      g.putImageData(img, 0, 0);
    }
    return c;
  }

  if (kind === 'paper-fiber') {
    const S = 256;
    c.width = S;
    c.height = S;
    const rnd = _lcg(31059);
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      for (let i = 0; i < S * S; i++) {
        const n = rnd();
        const warm = n > 0.5;
        const idx = i * 4;
        d[idx] = warm ? 245 : 68;
        d[idx + 1] = warm ? 236 : 54;
        d[idx + 2] = warm ? 216 : 38;
        d[idx + 3] = ((Math.abs(n - 0.5) * 2) * 18) | 0;
      }
      g.putImageData(img, 0, 0);
    }
    for (let f = 0; f < 56; f++) {
      const fx = rnd() * S;
      const fy = rnd() * S;
      const a = rnd() * Math.PI * 2;
      const len = 6 + rnd() * 14;
      g.strokeStyle = f % 3 === 0 ? 'rgba(92, 68, 40, 0.06)' : 'rgba(255, 248, 232, 0.075)';
      g.lineWidth = 0.5;
      drawWrappedStroke(S, S, () => {
        g.beginPath();
        g.moveTo(fx, fy);
        g.quadraticCurveTo(fx + Math.cos(a + 0.4) * len * 0.5, fy + Math.sin(a + 0.4) * len * 0.5, fx + Math.cos(a) * len, fy + Math.sin(a) * len);
        g.stroke();
      });
    }
    return c;
  }

  if (kind === 'ram-stealth') {
    // Strictly seamless 256x256 Have Glass V metallic RAM coating
    const S = 256;
    c.width = S;
    c.height = S;
    const rnd = _lcg(22091);
    const tau = (Math.PI * 2) / S;
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      for (let y = 0; y < S; y++) {
        const p1 = rnd() * Math.PI * 2;
        const p2 = rnd() * Math.PI * 2;
        for (let x = 0; x < S; x++) {
          const streak = Math.sin(x * tau * 3 + p1) * 4.5 + Math.cos(x * tau * 7 + p2) * 3.0;
          const mottle = Math.sin(x * tau * 2 + y * tau * 2) * 6 + Math.cos(x * tau * 4 - y * tau * 3) * 4.5;
          const n = streak + mottle + (rnd() - 0.5) * 8;
          const idx = (y * S + x) * 4;
          d[idx] = Math.max(0, Math.min(255, (124 + n) | 0));
          d[idx + 1] = Math.max(0, Math.min(255, (132 + n) | 0));
          d[idx + 2] = Math.max(0, Math.min(255, (144 + n * 1.04) | 0));
          d[idx + 3] = Math.max(8, Math.min(48, (20 + Math.abs(n) * 1.25) | 0));
        }
      }
      g.putImageData(img, 0, 0);
    }
    for (let i = 0; i < 34; i++) {
      const sx = rnd() * S;
      const sy = rnd() * S;
      const len = 18 + rnd() * 38;
      g.strokeStyle = i % 4 === 0 ? 'rgba(210, 218, 228, 0.055)' : 'rgba(8, 10, 14, 0.11)';
      g.lineWidth = 0.6 + rnd() * 0.8;
      drawWrappedStroke(S, S, () => {
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(sx - len, sy + (rnd() - 0.5) * 1.2);
        g.stroke();
      });
    }
    return c;
  }

  if (kind === 'powder-coat') {
    // Strictly seamless 128x128 fine matte powder-coated instrument steel (Tektronix / lab / clinical chassis)
    const S = 128;
    c.width = S;
    c.height = S;
    const rnd = _lcg(51923);
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      const tau = (Math.PI * 2) / S;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const pebble =
            Math.sin(x * tau * 23 + Math.sin(y * tau * 19) * 1.1) *
            Math.cos(y * tau * 21 + Math.cos(x * tau * 17) * 1.1);
          const micro = (rnd() - 0.5) * 0.9;
          const v = pebble * 0.44 + micro * 0.56;
          const idx = (y * S + x) * 4;
          if (v > 0) {
            d[idx] = 232; d[idx + 1] = 238; d[idx + 2] = 246;
            d[idx + 3] = Math.min(18, (v * 16) | 0);
          } else {
            d[idx] = 5; d[idx + 1] = 8; d[idx + 2] = 14;
            d[idx + 3] = Math.min(24, (-v * 21) | 0);
          }
        }
      }
      g.putImageData(img, 0, 0);
    }
    return c;
  }

  if (kind === 'anodized-matte') {
    // Strictly seamless 256x256 bead-blasted anodized aluminum micro-grain (Mutable / Braun / precision rack)
    const S = 256;
    c.width = S;
    c.height = S;
    const rnd = _lcg(64217);
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      for (let i = 0; i < S * S; i++) {
        // Triangular-distribution fine isotropic bead sparkle (smooth, non-harsh)
        const n = (rnd() + rnd()) * 0.5 - 0.5;
        const idx = i * 4;
        if (n >= 0) {
          d[idx] = 250; d[idx + 1] = 252; d[idx + 2] = 255;
          d[idx + 3] = Math.min(20, (n * 34) | 0);
        } else {
          d[idx] = 10; d[idx + 1] = 14; d[idx + 2] = 20;
          d[idx + 3] = Math.min(20, (-n * 34) | 0);
        }
      }
      g.putImageData(img, 0, 0);
    }
    return c;
  }

  if (kind === 'carbon-weave') {
    // Subtle satin 2x2 twill carbon-fiber weave (16x16 seamless tile, restrained low-contrast luxury finish)
    const S = 16;
    c.width = S;
    c.height = S;
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const cell = ((x >> 2) + (y >> 2)) & 3;
          const warp = cell < 2;
          const lx = (x & 3) / 3;
          const ly = (y & 3) / 3;
          const sheen = warp ? Math.sin(lx * Math.PI) : Math.sin(ly * Math.PI);
          const idx = (y * S + x) * 4;
          if (warp) {
            d[idx] = 220; d[idx + 1] = 228; d[idx + 2] = 240;
            d[idx + 3] = (4 + sheen * 14) | 0;
          } else {
            d[idx] = 6; d[idx + 1] = 8; d[idx + 2] = 12;
            d[idx + 3] = (8 + (1 - sheen) * 16) | 0;
          }
        }
      }
      g.putImageData(img, 0, 0);
    }
    return c;
  }

  if (kind === 'optical-slate') {
    // Strictly seamless 256x256 matte optical-bench dark slate / acoustic stone micro-stipple
    const S = 256;
    c.width = S;
    c.height = S;
    const rnd = _lcg(93179);
    const tau = (Math.PI * 2) / S;
    if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
      const img = g.createImageData(S, S);
      const d = img.data;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const cloud =
            Math.sin(x * tau * 3 + y * tau * 2) * 0.45 +
            Math.cos(x * tau * 5 - y * tau * 4) * 0.35;
          const speck = (rnd() - 0.5) * 0.9;
          const v = cloud * 0.45 + speck * 0.55;
          const idx = (y * S + x) * 4;
          if (v >= 0) {
            d[idx] = 190; d[idx + 1] = 205; d[idx + 2] = 224;
            d[idx + 3] = Math.min(14, (v * 13) | 0);
          } else {
            d[idx] = 2; d[idx + 1] = 4; d[idx + 2] = 8;
            d[idx + 3] = Math.min(18, (-v * 16) | 0);
          }
        }
      }
      g.putImageData(img, 0, 0);
    }
    return c;
  }

  // Strictly seamless 512x256 brushed anodized aluminum (ZERO vertical seam, ZERO horizontal tile jump)
  const W = 512, H = 256;
  c.width = W;
  c.height = H;
  const rnd = _lcg(kind.length * 4099 + (kind.charCodeAt(8) || 65));
  const isLight = kind === 'brushed-silver' || kind === 'brushed-champagne';
  const amp = isLight ? 9.5 : 6.2;
  const tauX = (Math.PI * 2) / W;

  if (typeof g.createImageData === 'function' && typeof g.putImageData === 'function') {
    const img = g.createImageData(W, H);
    const d = img.data;
    for (let y = 0; y < H; y++) {
      // Every row uses purely periodic harmonics over W so x=0 matches x=W-1 identically
      const rowBase = (rnd() - 0.5) * amp * 0.72;
      const p1 = rnd() * Math.PI * 2;
      const p2 = rnd() * Math.PI * 2;
      const p3 = rnd() * Math.PI * 2;
      const a1 = (rnd() - 0.5) * amp * 0.55;
      const a2 = (rnd() - 0.5) * amp * 0.35;
      const a3 = (rnd() - 0.5) * amp * 0.25;
      for (let x = 0; x < W; x++) {
        const wave =
          Math.sin(x * tauX * 1 + p1) * a1 +
          Math.sin(x * tauX * 3 + p2) * a2 +
          Math.cos(x * tauX * 7 + p3) * a3;
        const fine = (rnd() - 0.5) * amp * 0.28;
        const v = rowBase + wave + fine;
        const idx = (y * W + x) * 4;
        if (v >= 0) {
          d[idx] = 248; d[idx + 1] = 246; d[idx + 2] = 242;
          d[idx + 3] = Math.min(22, (v * (isLight ? 1.85 : 1.25)) | 0);
        } else {
          d[idx] = 6; d[idx + 1] = 7; d[idx + 2] = 9;
          d[idx + 3] = Math.min(20, (-v * (isLight ? 1.55 : 1.35)) | 0);
        }
      }
    }
    g.putImageData(img, 0, 0);
  }
  // Subtle wrapped hairline brushed streaks (horizontally wrapped so zero edge cutoff)
  for (let s = 0; s < 28; s++) {
    const sx = rnd() * W;
    const sy = rnd() * H;
    const len = 28 + rnd() * 96;
    g.strokeStyle = s % 3 === 0
      ? (isLight ? 'rgba(30, 34, 42, 0.048)' : 'rgba(224, 232, 242, 0.036)')
      : (isLight ? 'rgba(255, 255, 255, 0.085)' : 'rgba(0, 0, 0, 0.065)');
    g.lineWidth = 0.5;
    for (const ox of [-W, 0, W]) {
      g.beginPath();
      g.moveTo(sx + ox, sy);
      g.lineTo(sx + ox + len, sy);
      g.stroke();
    }
  }
  return c;
}

/**
 * Authentic Official Corporate SVG Vector Paths (viewBox 0 0 24 24):
 *  - SONY: 1973 Yasuo Kuroki Clarendon slab-serif wordmark (bbox x: 0..24, y: 9.8881..14.1118, aspect 5.682:1)
 *  - PlayStation: 1994 Manabu Sakamoto 3D perspective P+S mark (monochrome + 3-part classic 4-color subpaths)
 */
export const SONY_SVG_PATH =
  'M8.5505 9.8881c.921 0 1.6574.2303 2.2209.7423.3848.3485.5999.8454.5939 1.3665a1.9081 1.9081 0 0 1-.5939 1.3726c-.5272.4848-1.3483.7423-2.221.7423-.8725 0-1.6785-.2575-2.2148-.7423-.3908-.3485-.609-.8484-.603-1.3726 0-.518.2182-1.015.603-1.3665.5-.4545 1.3847-.7423 2.2149-.7423zm.003 3.6692c.4606 0 .8878-.1606 1.1878-.4575.2999-.2999.4332-.6605.4332-1.1029 0-.4242-.1484-.821-.4333-1.1029-.2938-.2908-.7332-.4545-1.1877-.4545s-.8938.1637-1.1907.4545c-.2848.2818-.4333.6787-.4333 1.103-.006.409.1485.806.4333 1.1029.2969.2939.7332.4575 1.1907.4575zm-4.8418-1.9665c.1605.0424.315.094.4666.1636a1.352 1.352 0 0 1 .3787.2576c.197.206.309.4817.306.7665a.9643.9643 0 0 1-.3787.7788 2.0662 2.0662 0 0 1-.709.3485 3.7231 3.7231 0 0 1-1.1938.1697c-.352 0-.5467-.0406-.8138-.0962l-.077-.016c-.294-.0666-.5817-.1575-.8575-.2787a.0695.0695 0 0 0-.0424-.0121c-.0454 0-.0818.0394-.0818.0848v.203H.1212v-1.4786h.5242a.7559.7559 0 0 0 .1363.418c.2121.2607.4394.3607.6575.4395.3666.1212.7514.1848 1.1362.1969.5526 0 .8756-.134.9455-.163l.009-.0037.0062-.0023c.0616-.0226.3119-.1143.3119-.3916 0-.2743-.2338-.334-.387-.373l-.022-.0058c-.1708-.046-.562-.0872-.9897-.1323l-.1526-.016c-.4848-.0515-.9696-.1273-1.1968-.1758-.4977-.1097-.6942-.2917-.816-.4045l-.0082-.0076A1.0192 1.0192 0 0 1 0 11.1608c0-.497.3394-.797.7575-.9817.4454-.2.9756-.288 1.4392-.288.8211.0031 1.4877.2697 1.727.394.097.0515.1455-.0121.1455-.0606v-.1484h.5272v1.2876h-.4727a.9056.9056 0 0 0-.2939-.4909 1.289 1.289 0 0 0-.297-.1787c-.3968-.1667-.821-.2515-1.2513-.2455-.4423 0-.8665.085-1.0786.2153-.1333.0818-.2.1848-.2.306 0 .1727.1454.2424.2182.2636.1967.0597.6328.103.972.1369.0736.0073.1426.0142.2036.0206.3272.0334 1.012.1243 1.315.2zm18.1673-.9966v-.4787H24v.4696h-.4757c-.1727 0-.2424.0334-.3727.1788l-1.4271 1.63a.098.098 0 0 0-.0182.0698v.7423a1.106 1.106 0 0 0 .0121.103.1496.1496 0 0 0 .1.0909.9368.9368 0 0 0 .1303.009h.4848v.4698h-2.5724v-.4697h.4606a.9343.9343 0 0 0 .1302-.0091.1627.1627 0 0 0 .1031-.091.5626.5626 0 0 0 .009-.1v-.7422c0-.0242 0-.0242-.0333-.0636a606.7592 606.7592 0 0 0-1.4119-1.6028c-.0758-.0788-.2061-.2061-.406-.2061h-.4576v-.4696h2.5876v.4696h-.3121c-.0697 0-.1182.0697-.0576.1455 0 0 .8696 1.0392.8787 1.0513.0091.0122.0152.0122.0273.003.0121-.009.8938-1.0453.8999-1.0543a.0912.0912 0 0 0-.0182-.1273.1095.1095 0 0 0-.0606-.0182zm-6.284-.0031h.4848c.2212 0 .2606.0848.2636.2909l.0273 1.5664-2.5815-2.324H11.944v.4697h.412c.297 0 .3182.1636.3182.309v2.2138c.0004.1285.0009.295-.1818.295h-.506v.4667h2.1634v-.4697h-.5273c-.212 0-.2211-.097-.2242-.303v-1.8816l2.9724 2.6511h.7575l-.0394-2.9966c.003-.218.0182-.2908.2424-.2908h.4726v-.4697H15.595Z';

export const PLAYSTATION_COLOR_PATHS = {
  p: 'M8.984 2.596v17.547l3.915 1.261V6.688c0-.69.304-1.151.794-.991.636.18.76.814.76 1.505v5.875c2.441 1.193 4.362-.002 4.362-3.152 0-3.237-1.126-4.675-4.438-5.827-1.307-.448-3.728-1.186-5.39-1.502z',
  sRight: 'M13.64 18.837l6.296-2.275c.715-.258.826-.625.246-.818-.586-.192-1.637-.139-2.357.123l-4.205 1.5V14.98l.24-.085s1.201-.42 2.913-.615c1.696-.18 3.785.03 5.437.661 1.848.601 2.04 1.472 1.576 2.072-.465.6-1.622 1.036-1.622 1.036l-8.544 3.107V18.86z',
  sLeft: 'M1.807 18.6c-1.9-.545-2.214-1.668-1.352-2.32.801-.586 2.16-1.052 2.16-1.052l5.615-2.013v2.313L4.205 17c-.705.271-.825.632-.239.826.586.195 1.637.15 2.343-.12L8.247 17v2.074c-.12.03-.256.044-.39.073-1.939.331-3.996.196-6.038-.479z',
};

export const PLAYSTATION_SVG_PATH =
  `${PLAYSTATION_COLOR_PATHS.p}${PLAYSTATION_COLOR_PATHS.sRight}${PLAYSTATION_COLOR_PATHS.sLeft}`;

const _CACHED_PATHS = {};
function _getPath2D(key, d) {
  if (typeof Path2D === 'undefined') return null;
  if (!_CACHED_PATHS[key]) _CACHED_PATHS[key] = new Path2D(d);
  return _CACHED_PATHS[key];
}

/**
 * Pure-vector BRAUN wordmark featuring Wolfgang Schmittel's iconic elevated-arch 'A'.
 * Normalized space: 640 x 140 (cap height B/R/U/N = 100 from y=24..124, A crown rises to y=4).
 */
function buildBraunVectorPath(ctx) {
  const sw = 24;
  // B (x: 0..104)
  ctx.moveTo(0, 24);
  ctx.lineTo(66, 24);
  ctx.bezierCurveTo(92, 24, 102, 37, 102, 52);
  ctx.bezierCurveTo(102, 65, 93, 72, 82, 74);
  ctx.bezierCurveTo(96, 77, 106, 87, 106, 100);
  ctx.bezierCurveTo(106, 117, 92, 124, 68, 124);
  ctx.lineTo(0, 124);
  ctx.closePath();
  ctx.moveTo(25, 44); ctx.lineTo(25, 65); ctx.lineTo(62, 65);
  ctx.bezierCurveTo(73, 65, 77, 60, 77, 54);
  ctx.bezierCurveTo(77, 48, 73, 44, 62, 44);
  ctx.closePath();
  ctx.moveTo(25, 83); ctx.lineTo(25, 104); ctx.lineTo(66, 104);
  ctx.bezierCurveTo(78, 104, 81, 99, 81, 93);
  ctx.bezierCurveTo(81, 87, 78, 83, 66, 83);
  ctx.closePath();

  // R (x: 124..230)
  ctx.moveTo(124, 24);
  ctx.lineTo(192, 24);
  ctx.bezierCurveTo(217, 24, 228, 38, 228, 56);
  ctx.bezierCurveTo(228, 72, 217, 83, 200, 86);
  ctx.lineTo(230, 124);
  ctx.lineTo(198, 124);
  ctx.lineTo(171, 88);
  ctx.lineTo(149, 88);
  ctx.lineTo(149, 124);
  ctx.lineTo(124, 124);
  ctx.closePath();
  ctx.moveTo(149, 44); ctx.lineTo(149, 69); ctx.lineTo(188, 69);
  ctx.bezierCurveTo(199, 69, 203, 63, 203, 56);
  ctx.bezierCurveTo(203, 49, 199, 44, 188, 44);
  ctx.closePath();

  // Elevated-Arch A (x: 248..356, crown rises to y=4 above standard cap height y=24!)
  ctx.moveTo(248, 124);
  ctx.lineTo(248, 50);
  ctx.bezierCurveTo(248, 18, 272, 4, 302, 4);
  ctx.bezierCurveTo(332, 4, 356, 18, 356, 50);
  ctx.lineTo(356, 124);
  ctx.lineTo(331, 124);
  ctx.lineTo(331, 92);
  ctx.lineTo(273, 92);
  ctx.lineTo(273, 124);
  ctx.closePath();
  ctx.moveTo(273, 72);
  ctx.lineTo(331, 72);
  ctx.lineTo(331, 50);
  ctx.bezierCurveTo(331, 32, 319, 24, 302, 24);
  ctx.bezierCurveTo(285, 24, 273, 32, 273, 50);
  ctx.closePath();

  // U (x: 374..480)
  ctx.moveTo(374, 24);
  ctx.lineTo(374 + sw, 24);
  ctx.lineTo(374 + sw, 88);
  ctx.bezierCurveTo(374 + sw, 101, 408, 105, 427, 105);
  ctx.bezierCurveTo(446, 105, 456, 101, 456, 88);
  ctx.lineTo(456, 24);
  ctx.lineTo(480, 24);
  ctx.lineTo(480, 90);
  ctx.bezierCurveTo(480, 114, 460, 125, 427, 125);
  ctx.bezierCurveTo(394, 125, 374, 114, 374, 90);
  ctx.closePath();

  // N (x: 500..606 — rounded shoulder Braun N)
  ctx.moveTo(500, 124);
  ctx.lineTo(500, 24);
  ctx.lineTo(568, 24);
  ctx.bezierCurveTo(594, 24, 606, 37, 606, 58);
  ctx.lineTo(606, 124);
  ctx.lineTo(582, 124);
  ctx.lineTo(582, 60);
  ctx.bezierCurveTo(582, 48, 575, 44, 560, 44);
  ctx.lineTo(525, 44);
  ctx.lineTo(525, 124);
  ctx.closePath();
}

/**
 * Pure-vector Pioneer Omega + Tuning Fork iconic mark (1969–1998 Hi-Fi era).
 */
function drawPioneerOmegaMark(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.1, r * 0.22);
  ctx.lineCap = 'butt';
  // Open Omega ring (bottom gap)
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, Math.PI * 0.72, Math.PI * 2.28);
  ctx.stroke();
  // Omega feet
  const footY = cy + r * 0.74;
  ctx.fillRect(cx - r * 0.94, footY - r * 0.10, r * 0.44, r * 0.20);
  ctx.fillRect(cx + r * 0.50, footY - r * 0.10, r * 0.44, r * 0.20);
  // Central resonant tuning fork
  const fw = r * 0.26;
  ctx.lineWidth = Math.max(0.95, r * 0.16);
  ctx.beginPath();
  ctx.moveTo(cx - fw, cy - r * 0.46);
  ctx.lineTo(cx - fw, cy + r * 0.04);
  ctx.arc(cx, cy + r * 0.04, fw, Math.PI, 0, true);
  ctx.lineTo(cx + fw, cy - r * 0.46);
  ctx.moveTo(cx, cy + r * 0.04 + fw);
  ctx.lineTo(cx, cy + r * 0.78);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the exact official corporate SONY Clarendon SVG wordmark
 * matching physical Hi-Fi / Broadcast / PlayStation hardware printing.
 */
export function drawSonyLogo(ctx, x, y, height = 14, opts = {}, legacyAlign) {
  const normalizedOpts = typeof opts === 'string'
    ? {
      finish: /^#(?:0|1|2|3|4|5)/i.test(opts) ? 'obsidian' : 'white',
      color: opts,
      align: legacyAlign || 'left',
    }
    : (opts || {});
  const align = normalizedOpts.align || 'left';
  const finish = normalizedOpts.finish || 'chrome';
  const plate = !!normalizedOpts.plate;
  const h = Math.max(7, height);
  // Exact official SVG bounding box: x: 0..24, y: 9.8881..14.1118 (height = 4.2237, aspect = 5.6822)
  const SVG_MIN_Y = 9.8881;
  const SVG_H = 4.2237;
  const SVG_W = 24.0;
  const totalW = h * (SVG_W / SVG_H);
  const startX = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
  const topY = y - h * 0.84;
  const sx = totalW / SVG_W;
  const sy = h / SVG_H;

  ctx.save();

  if (plate) {
    const padX = h * 0.40;
    const padY = h * 0.24;
    const px = startX - padX;
    const py = topY - padY;
    const pw = totalW + padX * 2;
    const ph = h + padY * 2;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, Math.max(2, h * 0.12));
    const pg = ctx.createLinearGradient(px, py, px, py + ph);
    if (finish === 'copper' || finish === 'gold') {
      pg.addColorStop(0, '#22190f');
      pg.addColorStop(1, '#120d08');
    } else {
      pg.addColorStop(0, '#16181c');
      pg.addColorStop(1, '#0b0d10');
    }
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.lineWidth = Math.max(0.75, h * 0.055);
    ctx.strokeStyle = finish === 'copper' || finish === 'gold'
      ? 'rgba(222, 178, 102, 0.42)'
      : 'rgba(222, 228, 238, 0.24)';
    ctx.stroke();
  }

  // Authentic matte-satin metallic ink gradient in local SVG y-space (9.8881..14.1118)
  const grad = ctx.createLinearGradient(0, SVG_MIN_Y, 0, SVG_MIN_Y + SVG_H);
  if (normalizedOpts.color) {
    grad.addColorStop(0.0, normalizedOpts.color);
    grad.addColorStop(1.0, normalizedOpts.color);
  } else if (finish === 'copper') {
    grad.addColorStop(0.0, '#f0d5b2');
    grad.addColorStop(0.48, '#cb8e52');
    grad.addColorStop(1.0, '#96612e');
  } else if (finish === 'gold') {
    grad.addColorStop(0.0, '#f6e4a8');
    grad.addColorStop(0.50, '#d5b058');
    grad.addColorStop(1.0, '#a27c2a');
  } else if (finish === 'white') {
    grad.addColorStop(0.0, '#f8fafc');
    grad.addColorStop(1.0, '#d8dde6');
  } else if (finish === 'titanium') {
    grad.addColorStop(0.0, '#e8ecf2');
    grad.addColorStop(0.52, '#b8c0ce');
    grad.addColorStop(1.0, '#8d96a6');
  } else if (finish === 'obsidian') {
    grad.addColorStop(0.0, '#272c35');
    grad.addColorStop(0.55, '#12151b');
    grad.addColorStop(1.0, '#1e232c');
  } else {
    grad.addColorStop(0.0, '#f0f2f6');
    grad.addColorStop(0.45, '#d4d9e2');
    grad.addColorStop(0.56, '#c0c6d2');
    grad.addColorStop(1.0, '#dfe4ec');
  }

  const sonyPath = _getPath2D('sony', SONY_SVG_PATH);
  const renderVectorPass = (ox, oy, fill) => {
    if (!sonyPath) return;
    ctx.save();
    ctx.translate(startX + ox, topY + oy);
    ctx.scale(sx, sy);
    ctx.translate(0, -SVG_MIN_Y);
    ctx.fillStyle = fill;
    ctx.fill(sonyPath, 'evenodd');
    ctx.restore();
  };

  if (sonyPath) {
    if (finish === 'obsidian') {
      renderVectorPass(0, Math.max(0.45, h * 0.042), 'rgba(255, 255, 255, 0.26)');
      renderVectorPass(0, 0, grad);
    } else {
      renderVectorPass(0, Math.max(0.5, h * 0.045), 'rgba(0, 0, 0, 0.62)');
      renderVectorPass(0, 0, grad);
      renderVectorPass(0, -Math.max(0.25, h * 0.02), 'rgba(255, 255, 255, 0.16)');
    }
  } else {
    ctx.font = `700 ${h.toFixed(1)}px "Georgia", "Times New Roman", serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = finish === 'obsidian' ? '#181c24' : '#e2e8f0';
    ctx.fillText('SONY', x, y);
  }

  ctx.restore();
  return totalW;
}

/**
 * Draws the exact official PlayStation corporate SVG emblem (Manabu Sakamoto 1994 geometry).
 * Supports both classic 4-color Pantone ink (`{ color: true }`) and monochrome metallic/enamel finishes.
 */
export function drawPlayStationLogo(ctx, cx, cy, size = 48, opts = {}) {
  const s = Math.max(10, size);
  const scale = s / 24.0;
  const useColor = opts.color !== false && !opts.finish;
  const finish = opts.finish || 'white';

  ctx.save();
  ctx.translate(cx - s * 0.5, cy - s * 0.5);
  ctx.scale(scale, scale);

  if (opts.shadow !== false) {
    ctx.shadowColor = finish === 'obsidian' ? 'rgba(255, 255, 255, 0.20)' : 'rgba(0, 0, 0, 0.34)';
    ctx.shadowBlur = 1.6;
    ctx.shadowOffsetY = 0.55;
  }

  if (useColor) {
    const pPath = _getPath2D('ps_p', PLAYSTATION_COLOR_PATHS.p);
    const rPath = _getPath2D('ps_r', PLAYSTATION_COLOR_PATHS.sRight);
    const lPath = _getPath2D('ps_l', PLAYSTATION_COLOR_PATHS.sLeft);
    if (pPath && rPath && lPath) {
      // Right S-wing: Pantone Emerald-Teal inner bridge transitioning into PlayStation Cobalt Blue (#2E6DB4)
      const gRight = ctx.createLinearGradient(13.5, 17, 23.5, 16);
      gRight.addColorStop(0.0, '#00a99d');
      gRight.addColorStop(0.28, '#007bc1');
      gRight.addColorStop(1.0, '#2e6db4');
      ctx.fillStyle = gRight;
      ctx.fill(rPath);

      // Left S-wing: Classic Warm Yellow (#F3C300) outer curve transitioning into Emerald-Teal (#00A99D)
      const gLeft = ctx.createLinearGradient(0.4, 17, 8.4, 16);
      gLeft.addColorStop(0.0, '#f3c300');
      gLeft.addColorStop(0.56, '#e5b800');
      gLeft.addColorStop(0.84, '#00a99d');
      gLeft.addColorStop(1.0, '#00968c');
      ctx.fillStyle = gLeft;
      ctx.fill(lPath);

      // Upright 3D Sony-Crimson 'P' (#DF0024)
      const gP = ctx.createLinearGradient(9, 2.6, 18.8, 21.4);
      gP.addColorStop(0.0, '#ed1c2e');
      gP.addColorStop(0.52, '#df0024');
      gP.addColorStop(1.0, '#b5001c');
      ctx.fillStyle = gP;
      ctx.fill(pPath);
    }
  } else {
    const fullPath = _getPath2D('ps_full', PLAYSTATION_SVG_PATH);
    if (fullPath) {
      const grad = ctx.createLinearGradient(0, 2.5, 0, 21.5);
      if (finish === 'obsidian') {
        grad.addColorStop(0, '#262b36');
        grad.addColorStop(1, '#0f1218');
      } else if (finish === 'cobalt') {
        grad.addColorStop(0, '#60a5fa');
        grad.addColorStop(0.5, '#2563eb');
        grad.addColorStop(1, '#1d4ed8');
      } else if (finish === 'gold') {
        grad.addColorStop(0, '#fde68a');
        grad.addColorStop(0.55, '#d9a441');
        grad.addColorStop(1, '#926518');
      } else if (finish === 'chrome') {
        grad.addColorStop(0, '#f8fafc');
        grad.addColorStop(0.5, '#cbd5e1');
        grad.addColorStop(1, '#94a3b8');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(1, '#dbe4f0');
      }
      ctx.fillStyle = grad;
      ctx.fill(fullPath);
    }
  }

  ctx.restore();
}


/**
 * Draws an authentic die-cast gold/champagne SONY ES ("Elevated Standard") ingot badge
 * matching 1988–1998 TA-E2000ESD / TA-N77ES / TC-K950ES fascia medallions.
 */
export function drawSonyEsBadge(ctx, x, y, height = 14, opts = {}) {
  const h = Math.max(10, height);
  const w = h * 2.22;
  const r = Math.max(1.5, h * 0.10);
  const finish = opts.finish || 'gold';
  ctx.save();

  // Subtle cast drop shadow beneath raised die-cast badge
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 1.2, w, h, r);
  ctx.fill();

  // Chamfered ingot housing
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  if (finish === 'silver') {
    bg.addColorStop(0, '#323740');
    bg.addColorStop(0.5, '#191d24');
    bg.addColorStop(1, '#262b33');
  } else {
    bg.addColorStop(0, '#3a2c18');
    bg.addColorStop(0.45, '#1d150b');
    bg.addColorStop(0.85, '#2b2011');
    bg.addColorStop(1, '#44331c');
  }
  ctx.fillStyle = bg;
  ctx.fill();

  // Inner metallic gold/silver border hairline
  ctx.lineWidth = Math.max(0.85, h * 0.065);
  ctx.strokeStyle = finish === 'silver' ? 'rgba(218, 224, 234, 0.58)' : 'rgba(232, 192, 108, 0.72)';
  ctx.stroke();

  // Top chamfer catchlight
  ctx.fillStyle = 'rgba(255, 248, 224, 0.22)';
  ctx.fillRect(x + r, y + 0.6, w - r * 2, 0.8);

  // Authentic forward-italicized serif 'ES' engraving
  const tg = ctx.createLinearGradient(x, y + 2, x, y + h - 2);
  if (finish === 'silver') {
    tg.addColorStop(0, '#f4f7fc');
    tg.addColorStop(0.5, '#cdd4e0');
    tg.addColorStop(1, '#98a1b0');
  } else {
    tg.addColorStop(0, '#fbf0c4');
    tg.addColorStop(0.48, '#e0ba60');
    tg.addColorStop(1, '#a67f2a');
  }
  ctx.font = `italic 700 ${(h * 0.72).toFixed(1)}px "Georgia", "Times New Roman", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillText('ES', x + w * 0.50, y + h * 0.55 + 0.6);
  ctx.fillStyle = tg;
  ctx.fillText('ES', x + w * 0.50, y + h * 0.55);
  ctx.restore();
  return w;
}

/**
 * Draws Sony's faceted red/silver Xplod pentagon emblem for mobile audio decks.
 */
export function drawSonyXplodBadge(ctx, cx, cy, r = 9) {
  ctx.save();
  const pts = 5;
  ctx.beginPath();
  for (let i = 0; i < pts; i++) {
    const a = -Math.PI * 0.5 + (i * Math.PI * 2) / pts;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, '#ef323c');
  g.addColorStop(0.55, '#b8111c');
  g.addColorStop(1, '#700810');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(235, 240, 248, 0.75)';
  ctx.lineWidth = Math.max(0.8, r * 0.11);
  ctx.stroke();

  // Sharp inner metallic X slash
  ctx.strokeStyle = '#f4f6fa';
  ctx.lineWidth = Math.max(1.0, r * 0.16);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.44, cy - r * 0.34);
  ctx.lineTo(cx + r * 0.44, cy + r * 0.38);
  ctx.moveTo(cx + r * 0.40, cy - r * 0.36);
  ctx.lineTo(cx - r * 0.40, cy + r * 0.36);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws true-to-life real-world hardware & automotive brand badges.
 */
export function drawHardwareEmblem(ctx, brand, x, y, height = 12, opts = {}) {
  const b = (brand || '').toUpperCase().replace(/[^A-Z0-9&]/g, '');
  if (b === 'SONY') {
    return drawSonyLogo(ctx, x, y, height, opts);
  }

  const align = opts.align || 'left';
  const finish = opts.finish || 'chrome';
  const h = Math.max(7, height);

  ctx.save();
  ctx.textBaseline = 'alphabetic';

  const makeInk = (fx, fy, fh, customFinish = finish) => {
    const g = ctx.createLinearGradient(fx, fy - fh, fx, fy + fh * 0.15);
    if (customFinish === 'gold' || b === 'ACCUPHASE') {
      g.addColorStop(0, '#f5e2a4');
      g.addColorStop(0.55, '#d2aa52');
      g.addColorStop(1, '#9b7424');
    } else if (customFinish === 'emerald' || b === 'MCINTOSH') {
      g.addColorStop(0, '#9cfac8');
      g.addColorStop(0.5, '#1ee682');
      g.addColorStop(1, '#08964e');
    } else if (customFinish === 'copper') {
      g.addColorStop(0, '#f0d4b2');
      g.addColorStop(0.55, '#c6884e');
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
      g.addColorStop(0, '#22262d');
      g.addColorStop(0.55, '#101318');
      g.addColorStop(1, '#1a1e25');
    } else {
      g.addColorStop(0, '#f0f2f6');
      g.addColorStop(0.5, '#cfd5e0');
      g.addColorStop(1, '#b6bfcd');
    }
    return g;
  };

  // BRAUN: pure vector Dieter Rams / Wolfgang Schmittel elevated-arch A wordmark
  if (b === 'BRAUN') {
    const totalW = h * 4.58;
    const startX = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
    const topY = y - h * 0.90;
    const sx = totalW / 606;
    const sy = h / 124;
    const ink = makeInk(startX, y, h);

    const drawPass = (ox, oy, fill) => {
      ctx.save();
      ctx.translate(startX + ox, topY + oy);
      ctx.scale(sx, sy);
      ctx.beginPath();
      buildBraunVectorPath(ctx);
      ctx.fillStyle = fill;
      ctx.fill('evenodd');
      ctx.restore();
    };
    drawPass(0, Math.max(0.45, h * 0.045), finish === 'obsidian' ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.58)');
    drawPass(0, 0, ink);
    ctx.restore();
    return totalW;
  }

  // KENWOOD: authentic wide bold italic lettering with crimson delta integrated inside the 'W' peak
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

    // Signature crimson inverted delta nestled cleanly in center W valley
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
    return totalW;
  }

  // SSL / SOLID STATE LOGIC: authentic 4-stripe monogram mark
  if (b === 'SSL' || b === 'SOLIDSTATELOGIC') {
    const label = b === 'SSL' ? 'SSL' : 'SOLID STATE LOGIC';
    ctx.font = `800 ${h * 0.88}px "Inter", system-ui, sans-serif`;
    const tw = ctx.measureText(label).width;
    const barW = h * 1.15;
    const totalW = barW + h * 0.35 + tw;
    const sx = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
    const ink = makeInk(sx, y, h);
    ctx.fillStyle = ink;
    for (let i = 0; i < 4; i++) {
      const by = y - h * 0.72 + i * (h * 0.19);
      ctx.fillRect(sx, by, barW * (1 - i * 0.08), Math.max(1.1, h * 0.095));
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(label, sx + barW + h * 0.35, y + 0.6);
    ctx.fillStyle = ink;
    ctx.fillText(label, sx + barW + h * 0.35, y);
    ctx.restore();
    return totalW;
  }

  let fontFamily = '"Inter", "Segoe UI", system-ui, sans-serif';
  let weight = '800';
  let italic = '';

  if (b === 'MCINTOSH') {
    fontFamily = '"Georgia", "Palatino Linotype", "Times New Roman", serif';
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
  } else if (b === 'ACCUPHASE') {
    fontFamily = '"Georgia", "Times New Roman", serif';
    italic = 'italic ';
    weight = '700';
  } else if (b === 'NAKAMICHI' || b === 'NAGRA' || b === 'STUDER') {
    fontFamily = '"Georgia", serif';
    weight = '700';
  } else if (b === 'DENON' || b === 'BLAUPUNKT' || b === 'PANASONIC' || b === 'ECLIPSE') {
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
  const hasPioneerMark = b === 'PIONEER' && opts.mark !== false;
  const badgePrefixW = hasAlpineSlashes ? (h * (0.275 * 5 + 0.16))
    : hasBlaupunktDot ? (h * 0.92)
    : hasNakamichiMark ? (h * 1.08)
    : hasPioneerMark ? (h * 1.06)
    : 0;
  const totalW = badgePrefixW + textW;
  const startX = align === 'center' ? x - totalW * 0.5 : align === 'right' ? x - totalW : x;
  const drawX = startX + badgePrefixW;

  // Authentic /////ALPINE: 5 razor-crisp 24-deg brushed parallelograms
  if (hasAlpineSlashes) {
    const slashW = h * 0.155;
    const gap = h * 0.092;
    const slant = h * 0.31;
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

  // Authentic Pioneer Omega + Tuning Fork emblem
  if (hasPioneerMark) {
    const pCol = finish === 'obsidian' ? '#9e132b' : (finish === 'gold' ? '#d8b25a' : '#dce2ec');
    drawPioneerOmegaMark(ctx, startX + h * 0.42, y - h * 0.36, h * 0.40, pCol);
  }

  // Blaupunkt enameled cobalt-blue dot in machined bezel ring
  if (hasBlaupunktDot) {
    const dx = startX + h * 0.36;
    const dy = y - h * 0.36;
    const dr = h * 0.32;
    ctx.fillStyle = '#090d14';
    ctx.beginPath(); ctx.arc(dx, dy, dr * 1.16, 0, Math.PI * 2); ctx.fill();
    const dg = ctx.createRadialGradient(dx - dr * 0.32, dy - dr * 0.32, dr * 0.05, dx, dy, dr);
    dg.addColorStop(0, '#93c5fd');
    dg.addColorStop(0.32, '#1d4ed8');
    dg.addColorStop(1, '#0a1b54');
    ctx.fillStyle = dg;
    ctx.beginPath(); ctx.arc(dx, dy, dr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.lineWidth = Math.max(0.5, h * 0.045);
    ctx.stroke();
  }

  // Nakamichi iconic stepped geometric 'N' wave mark
  if (hasNakamichiMark) {
    const nx = startX + h * 0.04;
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
  let fillInk = makeInk(drawX, y, h);
  if (b === 'PIONEER' && finish === 'obsidian') {
    const pg = ctx.createLinearGradient(drawX, y - h, drawX, y);
    pg.addColorStop(0, '#b91c34');
    pg.addColorStop(1, '#840f22');
    fillInk = pg;
  }

  // Authentic McIntosh illuminated fiber-optic emerald glass bloom + signature underline flourish
  if (b === 'MCINTOSH') {
    ctx.save();
    ctx.shadowColor = 'rgba(22, 232, 128, 0.52)';
    ctx.shadowBlur = Math.max(4, h * 0.45);
    ctx.fillStyle = 'rgba(28, 235, 134, 0.28)';
    ctx.fillText(displayText, drawX, y);
    ctx.restore();
    // Signature delicate horizontal flourish line beneath "cIntosh"
    const mWidth = ctx.measureText('M').width;
    ctx.strokeStyle = 'rgba(42, 236, 138, 0.72)';
    ctx.lineWidth = Math.max(0.85, h * 0.065);
    ctx.beginPath();
    ctx.moveTo(drawX + mWidth * 0.94, y + h * 0.14);
    ctx.lineTo(drawX + textW * 0.98, y + h * 0.14);
    ctx.stroke();
  }

  // Restrained physical contact shadow / substrate rim
  ctx.fillStyle = finish === 'obsidian' ? 'rgba(255, 255, 255, 0.26)' : 'rgba(0, 0, 0, 0.65)';
  ctx.fillText(displayText, drawX, y + Math.max(0.5, h * 0.05));
  ctx.fillStyle = fillInk;
  ctx.fillText(displayText, drawX, y);

  ctx.restore();
  return totalW;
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
  ctx.strokeStyle = 'rgba(255,255,255,0.20)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws subtle settled dust & bevel grime along the lower crevice of a recessed glass window or bezel.
 */
export function drawBezelDustRim(ctx, x, y, w, h, alpha = 0.24) {
  ctx.save();
  const dustH = Math.max(3, Math.min(10, h * 0.08));
  const dg = ctx.createLinearGradient(x, y + h - dustH, x, y + h);
  dg.addColorStop(0, 'rgba(218, 206, 186, 0)');
  dg.addColorStop(0.65, `rgba(218, 206, 186, ${(alpha * 0.35).toFixed(3)})`);
  dg.addColorStop(1, `rgba(204, 192, 172, ${(alpha * 0.72).toFixed(3)})`);
  ctx.fillStyle = dg;
  ctx.fillRect(x + 2, y + h - dustH, Math.max(0, w - 4), dustH);

  // Subtle corner dust pockets
  for (const cx of [x + 4, x + w - 4]) {
    const cg = ctx.createRadialGradient(cx, y + h - 2, 0.5, cx, y + h - 2, dustH * 1.8);
    cg.addColorStop(0, `rgba(215, 204, 184, ${(alpha * 0.58).toFixed(3)})`);
    cg.addColorStop(1, 'rgba(215, 204, 184, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, y + h - 2, dustH * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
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
    g.addColorStop(0, '#dbd8d2');
    g.addColorStop(0.20, '#c0beb8');
    g.addColorStop(0.52, '#a9a7a2');
    g.addColorStop(0.86, '#8d8b86');
    g.addColorStop(1, '#716f6b');
  } else if (finish === 'champagne') {
    g.addColorStop(0, '#e6d3a8');
    g.addColorStop(0.24, '#cbb380');
    g.addColorStop(0.58, '#b49a66');
    g.addColorStop(1, '#876f40');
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
    g.addColorStop(0, '#222120');
    g.addColorStop(0.14, '#161514');
    g.addColorStop(0.88, '#0f0e0d');
    g.addColorStop(1, '#1c1a18');
  }
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  ctx.clip();
  const pat = getSurfacePattern(ctx, `brushed-${finish}`);
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(x, y, w, h);
  }

  // Subtle ambient wear patina along top edge & chamfer highlight
  const topHighlight = ctx.createLinearGradient(x, y, x + w, y);
  topHighlight.addColorStop(0, 'rgba(255,248,236,0.08)');
  topHighlight.addColorStop(0.25, 'rgba(255,248,236,0.24)');
  topHighlight.addColorStop(0.72, 'rgba(255,248,236,0.16)');
  topHighlight.addColorStop(1, 'rgba(255,248,236,0.06)');
  ctx.fillStyle = topHighlight;
  ctx.fillRect(x, y, w, 1.5);

  // Subtle bare-aluminum micro edge wear at chamfered bottom corners
  const wearG = ctx.createLinearGradient(x, y + h - 4, x + w, y + h);
  wearG.addColorStop(0, 'rgba(224, 222, 218, 0.15)');
  wearG.addColorStop(0.08, 'rgba(0, 0, 0, 0)');
  wearG.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
  wearG.addColorStop(1, 'rgba(224, 222, 218, 0.13)');
  ctx.fillStyle = wearG;
  ctx.fillRect(x, y + h - 3, w, 3);
  ctx.restore();

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.strokeStyle = finish === 'copper' ? 'rgba(216,148,88,0.34)' : 'rgba(255,248,235,0.14)';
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
 * recessed top overhang shadow, settled bottom dust rim, and airborne dust/micro-scuffs.
 */
export function drawOpticalGlassOverlay(ctx, x, y, w, h, r = 4, intensity = 0.09) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();

  // Top internal bezel drop shadow
  const topShd = ctx.createLinearGradient(x, y, x, y + Math.min(18, h * 0.18));
  topShd.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  topShd.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topShd;
  ctx.fillRect(x, y, w, Math.min(18, h * 0.18));

  // Soft graduated glass reflections
  const sheen = ctx.createLinearGradient(x, y, x + w * 0.65, y + h);
  sheen.addColorStop(0, `rgba(255, 250, 242, ${(intensity * 1.12).toFixed(3)})`);
  sheen.addColorStop(0.28, `rgba(235, 238, 244, ${(intensity * 0.36).toFixed(3)})`);
  sheen.addColorStop(0.58, `rgba(235, 238, 244, ${(intensity * 0.06).toFixed(3)})`);
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);

  // Subtle settled dust motes & micro-scuffs across glass lens
  const dust = getSurfacePattern(ctx, 'glass-dust');
  if (dust) {
    ctx.globalAlpha = 0.48;
    ctx.fillStyle = dust;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
  }

  // Fine dust settled into bottom inner glass bezel crevice
  drawBezelDustRim(ctx, x, y, w, h, 0.22);

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

/**
 * Computes a responsive, distortion-free chassis rectangle that scales cleanly
 * across 16:9, ultrawide, and compact viewports.
 */
export function computeAdaptiveDeckRect(w, h, opts = {}) {
  const maxAspect = opts.maxAspect ?? 2.65;
  const minAspect = opts.minAspect ?? 1.62;
  const maxHeightRatio = opts.maxHeightRatio ?? 0.88;
  const minPad = opts.minPad ?? Math.max(16, Math.min(w, h) * 0.042);
  const availW = Math.max(240, w - minPad * 2);
  const availH = Math.max(160, Math.min(h - minPad * 2, h * maxHeightRatio));

  let rw = availW;
  let rh = availH;

  if (rw / rh > maxAspect) {
    rw = Math.min(availW, rh * maxAspect);
  } else if (rw / rh < minAspect) {
    rh = Math.max(150, Math.min(availH, rw / minAspect));
  }
  const rx = (w - rw) * 0.5;
  const ry = (h - rh) * 0.5;
  return { rx, ry, rw, rh };
}

/**
 * Draws a soft multi-layered contact & ambient occlusion shadow beneath a hardware chassis.
 */
export function drawChassisShadow(ctx, x, y, w, h, r = 10) {
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.roundRect(x - 6, y + 10, w + 12, h + 10, r + 6);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.beginPath();
  ctx.roundRect(x - 2, y + 4, w + 4, h + 5, r + 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws authentic real-world automotive manufacturer crests & badges
 * (Lamborghini, Ferrari, Porsche, Bugatti, McLaren, Lexus, Nissan GT-R, Aston Martin, Pagani).
 */
export function drawAutoCrest(ctx, brand, cx, cy, size = 18) {
  const b = (brand || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const s = Math.max(8, size);
  ctx.save();
  ctx.translate(cx, cy);

  if (b === 'LAMBORGHINI' || b === 'COUNTACH') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, -s * 0.85);
    ctx.lineTo(s * 0.72, -s * 0.85);
    ctx.quadraticCurveTo(s * 0.74, s * 0.25, 0, s * 0.96);
    ctx.quadraticCurveTo(-s * 0.74, s * 0.25, -s * 0.72, -s * 0.85);
    ctx.closePath();
    ctx.fillStyle = '#0a0a0c';
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = Math.max(1.2, s * 0.10);
    ctx.stroke();

    ctx.fillStyle = '#e5c158';
    ctx.font = `900 ${Math.max(4, s * 0.20)}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LAMBORGHINI', 0, -s * 0.62);

    ctx.fillStyle = '#e6c252';
    ctx.beginPath();
    ctx.moveTo(-s * 0.42, s * 0.26);
    ctx.quadraticCurveTo(-s * 0.34, -s * 0.14, -s * 0.05, -s * 0.22);
    ctx.quadraticCurveTo(s * 0.18, -s * 0.30, s * 0.34, -s * 0.06);
    ctx.lineTo(s * 0.48, -s * 0.20);
    ctx.lineTo(s * 0.36, s * 0.02);
    ctx.lineTo(s * 0.40, s * 0.36);
    ctx.lineTo(s * 0.24, s * 0.36);
    ctx.lineTo(s * 0.18, s * 0.12);
    ctx.lineTo(-s * 0.12, s * 0.16);
    ctx.lineTo(-s * 0.26, s * 0.44);
    ctx.lineTo(-s * 0.40, s * 0.44);
    ctx.lineTo(-s * 0.30, s * 0.18);
    ctx.lineTo(-s * 0.48, s * 0.08);
    ctx.closePath();
    ctx.fill();
  } else if (b === 'FERRARI' || b === 'F40') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, -s * 0.88);
    ctx.lineTo(s * 0.72, -s * 0.88);
    ctx.quadraticCurveTo(s * 0.72, s * 0.28, 0, s * 0.96);
    ctx.quadraticCurveTo(-s * 0.72, s * 0.28, -s * 0.72, -s * 0.88);
    ctx.closePath();
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#15803d'; ctx.fillRect(-s, -s * 0.88, s * 2, s * 0.13);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-s, -s * 0.75, s * 2, s * 0.12);
    ctx.fillStyle = '#dc2626'; ctx.fillRect(-s, -s * 0.63, s * 2, s * 0.13);
    ctx.restore();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(1.1, s * 0.08);
    ctx.stroke();

    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.moveTo(-s * 0.18, s * 0.56);
    ctx.lineTo(-s * 0.12, s * 0.18);
    ctx.quadraticCurveTo(-s * 0.32, s * 0.04, -s * 0.16, -s * 0.24);
    ctx.lineTo(-s * 0.02, -s * 0.44);
    ctx.lineTo(s * 0.14, -s * 0.36);
    ctx.lineTo(s * 0.04, -s * 0.20);
    ctx.lineTo(s * 0.34, -s * 0.22);
    ctx.lineTo(s * 0.28, -s * 0.06);
    ctx.lineTo(s * 0.08, -s * 0.04);
    ctx.lineTo(s * 0.26, s * 0.26);
    ctx.lineTo(s * 0.12, s * 0.32);
    ctx.lineTo(-s * 0.02, s * 0.18);
    ctx.lineTo(s * 0.04, s * 0.56);
    ctx.closePath();
    ctx.fill();

    ctx.font = `900 ${Math.max(4, s * 0.24)}px "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.fillText('S', -s * 0.36, s * 0.50);
    ctx.fillText('F', s * 0.36, s * 0.50);
  } else if (b === 'PORSCHE' || b === 'GT3RS') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, -s * 0.85);
    ctx.lineTo(s * 0.72, -s * 0.85);
    ctx.quadraticCurveTo(s * 0.74, s * 0.26, 0, s * 0.96);
    ctx.quadraticCurveTo(-s * 0.74, s * 0.26, -s * 0.72, -s * 0.85);
    ctx.closePath();
    ctx.fillStyle = '#d4af37';
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = k % 2 === 0 ? '#b91c1c' : '#111827';
      ctx.fillRect(0, -s * 0.55 + k * s * 0.14, s * 0.8, s * 0.14);
      ctx.fillRect(-s * 0.8, s * 0.02 + k * s * 0.16, s * 0.8, s * 0.16);
    }
    ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(0.9, s * 0.07);
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(-s * 0.58, -s * 0.42 + k * s * 0.16);
      ctx.lineTo(-s * 0.10, -s * 0.46 + k * s * 0.16);
      ctx.moveTo(s * 0.10, s * 0.14 + k * s * 0.16);
      ctx.lineTo(s * 0.56, s * 0.10 + k * s * 0.16);
      ctx.stroke();
    }
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-s * 0.24, -s * 0.22, s * 0.48, s * 0.48);
    ctx.strokeRect(-s * 0.24, -s * 0.22, s * 0.48, s * 0.48);
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(0, s * 0.02, s * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = Math.max(1.1, s * 0.09);
    ctx.stroke();
  } else if (b === 'BUGATTI' || b === 'TOURBILLON') {
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 1.15, s * 0.64, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.6, s * 0.13);
    ctx.stroke();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * s * 1.03, Math.sin(a) * s * 0.54, Math.max(0.7, s * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = `900 ${Math.max(6, s * 0.44)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BUGATTI', 0, s * 0.08);
    ctx.font = `800 ${Math.max(4, s * 0.22)}px "Georgia", serif`;
    ctx.fillStyle = '#111827';
    ctx.fillText('EB', 0, -s * 0.26);
  } else if (b === 'MCLAREN' || b === 'MCLARENF1') {
    ctx.fillStyle = '#ff6b00';
    ctx.beginPath();
    ctx.moveTo(-s * 1.05, s * 0.24);
    ctx.bezierCurveTo(-s * 0.35, -s * 0.62, s * 0.72, -s * 0.66, s * 1.15, -s * 0.38);
    ctx.bezierCurveTo(s * 0.65, -s * 0.14, s * 0.15, -s * 0.24, -s * 0.28, s * 0.24);
    ctx.bezierCurveTo(-s * 0.48, s * 0.04, -s * 0.75, s * 0.08, -s * 1.05, s * 0.24);
    ctx.closePath();
    ctx.fill();
  } else if (b === 'LEXUS' || b === 'LFA') {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(1.4, s * 0.13);
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 1.02, s * 0.66, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.18, -s * 0.56);
    ctx.lineTo(-s * 0.42, s * 0.26);
    ctx.lineTo(s * 0.78, s * 0.26);
    ctx.stroke();
  } else if (b === 'GTR' || b === 'NISSANGTR' || b === 'R34') {
    ctx.fillStyle = '#090d14';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1.2, s * 0.09);
    ctx.beginPath();
    ctx.roundRect(-s * 0.78, -s * 0.78, s * 1.56, s * 1.56, s * 0.18);
    ctx.fill();
    ctx.stroke();
    ctx.font = `900 ${Math.max(6, s * 0.62)}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText('GT', 0, -s * 0.30);
    ctx.fillStyle = '#ef4444';
    ctx.fillText('R', 0, s * 0.34);
  } else if (b === 'ASTONMARTIN' || b === 'VALKYRIE') {
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(-s * 1.45, -s * 0.26);
    ctx.lineTo(s * 1.45, -s * 0.26);
    ctx.lineTo(s * 1.10, s * 0.34);
    ctx.lineTo(-s * 1.10, s * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#065f46';
    ctx.fillRect(-s * 0.74, -s * 0.14, s * 1.48, s * 0.26);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.max(4, s * 0.19)}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ASTON MARTIN', 0, -s * 0.01);
  } else if (b === 'PAGANI' || b === 'HUAYRA') {
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 1.18, s * 0.56, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1.4, s * 0.11);
    ctx.stroke();
    ctx.font = `800 ${Math.max(5, s * 0.38)}px "Georgia", serif`;
    ctx.fillStyle = '#f1f5f9';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PAGANI', 0, 0.5);
  }
  ctx.restore();
}

/**
 * Draws authentic aerospace markings (USAF low-vis Star-and-Bar, Skunk Works badge, NASA meatball).
 */
export function drawAeroEmblem(ctx, kind, cx, cy, size = 16, alpha = 0.72) {
  const k = (kind || '').toUpperCase();
  const s = Math.max(6, size);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = alpha;

  if (k === 'USAF') {
    ctx.fillStyle = 'rgba(186, 198, 214, 0.42)';
    ctx.strokeStyle = 'rgba(218, 228, 240, 0.62)';
    ctx.lineWidth = Math.max(0.8, s * 0.08);
    ctx.fillRect(-s * 1.95, -s * 0.28, s * 1.25, s * 0.56);
    ctx.strokeRect(-s * 1.95, -s * 0.28, s * 1.25, s * 0.56);
    ctx.fillRect(s * 0.70, -s * 0.28, s * 1.25, s * 0.56);
    ctx.strokeRect(s * 0.70, -s * 0.28, s * 1.25, s * 0.56);
    ctx.fillStyle = 'rgba(226, 234, 244, 0.55)';
    ctx.fillRect(-s * 1.92, -s * 0.08, s * 1.18, s * 0.16);
    ctx.fillRect(s * 0.74, -s * 0.08, s * 1.18, s * 0.16);
    ctx.beginPath(); ctx.arc(0, 0, s * 0.74, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? s * 0.68 : s * 0.27;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (k === 'SKUNKWORKS') {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = Math.max(1, s * 0.09);
    ctx.beginPath();
    ctx.moveTo(-s * 0.9, 0); ctx.lineTo(0, -s * 0.55); ctx.lineTo(s * 0.9, 0); ctx.lineTo(0, s * 0.55);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.font = `800 ${Math.max(5, s * 0.34)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ADP', 0, 0.5);
  } else if (k === 'NASA') {
    ctx.beginPath(); ctx.arc(0, 0, s * 0.82, 0, Math.PI * 2);
    ctx.fillStyle = '#0b3d91'; ctx.fill();
    ctx.strokeStyle = '#fc3d21'; ctx.lineWidth = Math.max(1.2, s * 0.12);
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, s * 0.42);
    ctx.lineTo(s * 0.16, -s * 0.64);
    ctx.lineTo(s * 0.52, s * 0.38);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.8, s * 0.07);
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.96, s * 0.28, -0.35, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(5, s * 0.44)}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NASA', 0, s * 0.04);
  }
  ctx.restore();
}

