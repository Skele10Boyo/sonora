import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SVG_SOURCE_PATH = path.join(REPO_ROOT, 'app', 'assets', 'icon.svg');
const OUTPUT_ICO_PATH = path.join(REPO_ROOT, 'build', 'icon.ico');

const ICON_SIZES = [256, 128, 64, 48, 32, 24, 16];
const SUPERSAMPLE = 4;
const VIEWBOX = 1024;

function parseHexColor(hex) {
  const clean = hex.trim().replace(/^#/, '');
  const expanded =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = Number.parseInt(expanded, 16);
  return {
    r: (num >> 16) & 0xff,
    g: (num >> 8) & 0xff,
    b: num & 0xff,
  };
}

function readSvgGradientStops(svgText, gradientId, fallbackStops) {
  const blockRe = new RegExp(
    `<linearGradient[^>]*id="${gradientId}"[^>]*>([\\s\\S]*?)</linearGradient>|<radialGradient[^>]*id="${gradientId}"[^>]*>([\\s\\S]*?)</radialGradient>`,
    'i'
  );
  const blockMatch = svgText.match(blockRe);
  if (!blockMatch) return fallbackStops;
  const inner = blockMatch[1] || blockMatch[2] || '';
  const stops = [];
  const stopRe = /<stop\b([^>]*)\/?>/gi;
  let m;
  while ((m = stopRe.exec(inner)) !== null) {
    const attrs = m[1];
    const offsetMatch = attrs.match(/offset="([^"]+)"/i);
    const colorMatch = attrs.match(/stop-color="([^"]+)"/i);
    const opacityMatch = attrs.match(/stop-opacity="([^"]+)"/i);
    if (!offsetMatch || !colorMatch) continue;
    const rawOffset = offsetMatch[1].trim();
    const offset = rawOffset.endsWith('%')
      ? Number.parseFloat(rawOffset) / 100
      : Number.parseFloat(rawOffset);
    const rgb = parseHexColor(colorMatch[1]);
    const a = opacityMatch ? Number.parseFloat(opacityMatch[1]) : 1;
    stops.push({ offset, r: rgb.r, g: rgb.g, b: rgb.b, a });
  }
  return stops.length >= 2 ? stops : fallbackStops;
}

function loadPaletteFromSvg() {
  let svgText = '';
  try {
    svgText = fs.readFileSync(SVG_SOURCE_PATH, 'utf8');
  } catch {
    svgText = '';
  }

  return {
    bg: readSvgGradientStops(svgText, 'bg', [
      { offset: 0, ...parseHexColor('#1e2330'), a: 1 },
      { offset: 0.5, ...parseHexColor('#0d1017'), a: 1 },
      { offset: 1, ...parseHexColor('#040508'), a: 1 },
    ]),
    rimOuter: readSvgGradientStops(svgText, 'rimOuter', [
      { offset: 0, ...parseHexColor('#e2e8f0'), a: 0.55 },
      { offset: 0.28, ...parseHexColor('#94a3b8'), a: 0.22 },
      { offset: 0.72, ...parseHexColor('#1e293b'), a: 0.4 },
      { offset: 1, ...parseHexColor('#64748b'), a: 0.35 },
    ]),
    glassSheen: readSvgGradientStops(svgText, 'glassSheen', [
      { offset: 0, ...parseHexColor('#ffffff'), a: 0.14 },
      { offset: 0.42, ...parseHexColor('#bae6fd'), a: 0.03 },
      { offset: 0.44, ...parseHexColor('#ffffff'), a: 0 },
      { offset: 1, ...parseHexColor('#ffffff'), a: 0 },
    ]),
    barCyan: readSvgGradientStops(svgText, 'barCyan', [
      { offset: 0, ...parseHexColor('#1d6fe8'), a: 1 },
      { offset: 0.55, ...parseHexColor('#56d4ff'), a: 1 },
      { offset: 1, ...parseHexColor('#f0fcff'), a: 1 },
    ]),
    barWarm: readSvgGradientStops(svgText, 'barWarm', [
      { offset: 0, ...parseHexColor('#d4580f'), a: 1 },
      { offset: 0.55, ...parseHexColor('#ffa91f'), a: 1 },
      { offset: 1, ...parseHexColor('#fff4d6'), a: 1 },
    ]),
    stageGlow: readSvgGradientStops(svgText, 'stageGlow', [
      { offset: 0, ...parseHexColor('#38bdf8'), a: 0.28 },
      { offset: 0.55, ...parseHexColor('#0284c7'), a: 0.08 },
      { offset: 1, ...parseHexColor('#000000'), a: 0 },
    ]),
    horizonGlow: readSvgGradientStops(svgText, 'horizonGlow', [
      { offset: 0, ...parseHexColor('#e0f2fe'), a: 0.85 },
      { offset: 0.5, ...parseHexColor('#38bdf8'), a: 0.25 },
      { offset: 1, ...parseHexColor('#38bdf8'), a: 0 },
    ]),
    reflectionCyan: parseHexColor('#56d4ff'),
    reflectionWarm: parseHexColor('#ffa91f'),
  };
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function sampleStops(stops, t) {
  const ct = clamp01(t);
  if (ct <= stops[0].offset) return stops[0];
  for (let i = 1; i < stops.length; i += 1) {
    const prev = stops[i - 1];
    const curr = stops[i];
    if (ct <= curr.offset) {
      const span = curr.offset - prev.offset;
      const f = span > 0 ? (ct - prev.offset) / span : 0;
      return {
        r: prev.r + (curr.r - prev.r) * f,
        g: prev.g + (curr.g - prev.g) * f,
        b: prev.b + (curr.b - prev.b) * f,
        a: prev.a + (curr.a - prev.a) * f,
      };
    }
  }
  return stops[stops.length - 1];
}

// Signed distance to axis-aligned rounded rectangle (negative inside).
function sdRoundedRect(px, py, x, y, w, h, rx) {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const qx = Math.abs(px - cx) - (hw - rx);
  const qy = Math.abs(py - cy) - (hh - rx);
  const ox = qx > 0 ? qx : 0;
  const oy = qy > 0 ? qy : 0;
  const outside = Math.hypot(ox, oy);
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - rx;
}

// Signed distance to horizontal capsule line segment.
function sdHorizontalSegment(px, py, x1, x2, y, halfWidth) {
  const cx = px < x1 ? x1 : px > x2 ? x2 : px;
  return Math.hypot(px - cx, py - y) - halfWidth;
}

function linearProjection(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const denom = dx * dx + dy * dy;
  if (denom <= 0) return 0;
  return ((x - x1) * dx + (y - y1) * dy) / denom;
}

// Source-over blend using premultiplied accumulator [r, g, b, a] in 0..1 space.
function blendOver(dst, r255, g255, b255, alpha) {
  if (alpha <= 0) return;
  const a = alpha >= 1 ? 1 : alpha;
  const inv = 1 - a;
  const sr = r255 / 255;
  const sg = g255 / 255;
  const sb = b255 / 255;
  dst[0] = sr * a + dst[0] * inv;
  dst[1] = sg * a + dst[1] * inv;
  dst[2] = sb * a + dst[2] * inv;
  dst[3] = a + dst[3] * inv;
}

function buildSceneConfig(size) {
  const isSmall = size <= 32;

  if (isSmall) {
    // 5 thickened, high-contrast rounded spectrum bars with >= 1px dark gap at 16px.
    const bars = [
      { x: 146, y: 448, w: 92, h: 260, rx: 46, kind: 'cyan', opacity: 0.92, reflH: 64 },
      { x: 306, y: 292, w: 92, h: 416, rx: 46, kind: 'cyan', opacity: 1.0, reflH: 96 },
      { x: 466, y: 176, w: 92, h: 532, rx: 46, kind: 'cyan', opacity: 1.0, reflH: 120 },
      { x: 626, y: 268, w: 92, h: 440, rx: 46, kind: 'warm', opacity: 1.0, reflH: 102 },
      { x: 786, y: 396, w: 92, h: 312, rx: 46, kind: 'warm', opacity: 0.98, reflH: 76 },
    ];
    return {
      isSmall: true,
      barGlowPad: size <= 24 ? 0 : 22,
      card: { x: 24, y: 24, w: 976, h: 976, rx: 220 },
      outerRim: { x: 36, y: 36, w: 952, h: 952, rx: 208, width: size <= 16 ? 26 : size <= 24 ? 22 : 16 },
      innerRim: { x: 70, y: 70, w: 884, h: 884, rx: 176, width: size <= 24 ? 10 : 6, alpha: 0.14 },
      horizon: { x1: 128, x2: 896, y: 736, width: size <= 16 ? 24 : 18, alpha: 0.36, rxGlow: 400, ryGlow: 32, glowOpacity: 0.65 },
      reflY: 760,
      reflRx: 40,
      reflOpacity: 0.28,
      bars,
    };
  }

  // Exact visual parity with app/assets/icon.svg for 48..256px.
  const bars = [
    { x: 214, y: 486, w: 58, h: 196, rx: 29, kind: 'cyan', opacity: 0.74, reflH: 52 },
    { x: 308, y: 346, w: 58, h: 336, rx: 29, kind: 'cyan', opacity: 0.93, reflH: 82 },
    { x: 402, y: 240, w: 58, h: 442, rx: 29, kind: 'cyan', opacity: 1.0, reflH: 106 },
    { x: 496, y: 306, w: 58, h: 376, rx: 29, kind: 'warm', opacity: 1.0, reflH: 90 },
    { x: 590, y: 388, w: 58, h: 294, rx: 29, kind: 'warm', opacity: 0.92, reflH: 70 },
    { x: 684, y: 460, w: 58, h: 222, rx: 29, kind: 'cyan', opacity: 0.84, reflH: 50 },
    { x: 778, y: 544, w: 36, h: 138, rx: 18, kind: 'cyan', opacity: 0.58, reflH: 30 },
  ];
  return {
    isSmall: false,
    barGlowPad: 22,
    card: { x: 44, y: 44, w: 936, h: 936, rx: 216 },
    outerRim: { x: 48, y: 48, w: 928, h: 928, rx: 212, width: size <= 64 ? 10 : 6 },
    innerRim: { x: 76, y: 76, w: 872, h: 872, rx: 184, width: size <= 64 ? 4 : 2, alpha: 0.08 },
    horizon: { x1: 184, x2: 840, y: 702, width: size <= 64 ? 8 : 4, alpha: 0.24, rxGlow: 340, ryGlow: 18, glowOpacity: 0.58 },
    reflY: 718,
    reflRx: 20,
    reflOpacity: 0.22,
    bars,
  };
}

function sampleScene(u, v, scene, palette, dst) {
  dst[0] = 0;
  dst[1] = 0;
  dst[2] = 0;
  dst[3] = 0;

  const { card, outerRim, innerRim, horizon, bars } = scene;
  const dCard = sdRoundedRect(u, v, card.x, card.y, card.w, card.h, card.rx);
  if (dCard > 1.5) return;

  // Base rounded obsidian squircle.
  const cardCoverage = dCard <= 0 ? 1 : 0;
  if (cardCoverage > 0) {
    const tBg = linearProjection(
      u,
      v,
      card.x,
      card.y,
      card.x + card.w * 0.85,
      card.y + card.h
    );
    const bgCol = sampleStops(palette.bg, tBg);
    blendOver(dst, bgCol.r, bgCol.g, bgCol.b, bgCol.a);

    // Subtle radial Arctic Cyan stage glow anchored below center.
    const sgCx = card.x + card.w * 0.5;
    const sgCy = card.y + card.h * 0.62;
    const sgR = card.w * 0.48;
    const sgDist = Math.hypot(u - sgCx, v - sgCy) / sgR;
    if (sgDist < 1) {
      const sgCol = sampleStops(palette.stageGlow, sgDist);
      blendOver(dst, sgCol.r, sgCol.g, sgCol.b, sgCol.a);
    }

    // Diagonal top-left specular glass sheen.
    const tSheen = linearProjection(
      u,
      v,
      card.x,
      card.y,
      card.x + card.w * 0.45,
      card.y + card.h * 0.72
    );
    if (tSheen < 0.44) {
      const sheenCol = sampleStops(palette.glassSheen, tSheen);
      blendOver(dst, sheenCol.r, sheenCol.g, sheenCol.b, sheenCol.a);
    }

    // Inner specular bevel hairline.
    const dInner = Math.abs(
      sdRoundedRect(u, v, innerRim.x, innerRim.y, innerRim.w, innerRim.h, innerRim.rx)
    );
    if (dInner <= innerRim.width * 0.5) {
      blendOver(dst, 255, 255, 255, innerRim.alpha);
    }

    // Soft elliptical glow along the horizon stage line.
    const hx = (u - 512) / horizon.rxGlow;
    const hy = (v - horizon.y) / horizon.ryGlow;
    const hDist = Math.hypot(hx, hy);
    if (hDist < 1) {
      const hgCol = sampleStops(palette.horizonGlow, hDist);
      blendOver(dst, hgCol.r, hgCol.g, hgCol.b, hgCol.a * horizon.glowOpacity);
    }

    // Crisp horizon baseline.
    const dHorizon = sdHorizontalSegment(
      u,
      v,
      horizon.x1,
      horizon.x2,
      horizon.y,
      horizon.width * 0.5
    );
    if (dHorizon <= 0) {
      blendOver(dst, 255, 255, 255, horizon.alpha);
    }

    // Subtle floor reflections beneath the horizon line.
    for (let i = 0; i < bars.length; i += 1) {
      const bar = bars[i];
      const ry = scene.reflY;
      const rh = bar.reflH;
      if (v < ry - 1 || v > ry + rh + 1 || u < bar.x - 1 || u > bar.x + bar.w + 1) continue;
      const rRx = Math.min(scene.reflRx, bar.w * 0.5, rh * 0.5);
      const dRefl = sdRoundedRect(u, v, bar.x, ry, bar.w, rh, rRx);
      if (dRefl <= 0) {
        const reflCol = bar.kind === 'warm' ? palette.reflectionWarm : palette.reflectionCyan;
        const fade = 1 - clamp01((v - ry) / rh) * 0.72;
        blendOver(dst, reflCol.r, reflCol.g, reflCol.b, scene.reflOpacity * bar.opacity * fade);
      }
    }

    // Main rounded spectrum bars with soft ambient aura directly behind each bar.
    for (let i = 0; i < bars.length; i += 1) {
      const bar = bars[i];
      const pad = scene.barGlowPad;
      if (
        u < bar.x - pad ||
        u > bar.x + bar.w + pad ||
        v < bar.y - pad ||
        v > bar.y + bar.h + pad
      ) {
        continue;
      }
      const dBar = sdRoundedRect(u, v, bar.x, bar.y, bar.w, bar.h, bar.rx);
      if (pad > 0 && dBar > 0 && dBar < pad) {
        const glowT = 1 - dBar / pad;
        const glowRgb = bar.kind === 'warm' ? palette.reflectionWarm : palette.reflectionCyan;
        blendOver(
          dst,
          glowRgb.r,
          glowRgb.g,
          glowRgb.b,
          glowT * glowT * (scene.isSmall ? 0.14 : 0.12) * bar.opacity
        );
      }
      if (dBar <= 0) {
        // Bottom -> top gradient (y1=1, y2=0).
        const tBar = 1 - (v - bar.y) / bar.h;
        const stops = bar.kind === 'warm' ? palette.barWarm : palette.barCyan;
        const col = sampleStops(stops, tBar);
        blendOver(dst, col.r, col.g, col.b, col.a * bar.opacity);
      }
    }

    // Slight top-edge specular polish inside the outer bezel.
    const dTopEdge = sdRoundedRect(u, v, outerRim.x, outerRim.y, outerRim.w, outerRim.h, outerRim.rx);
    if (dTopEdge <= 0 && dTopEdge >= -outerRim.width * 1.1 && v < card.y + card.h * 0.22) {
      const tTop = 1 - clamp01((v - outerRim.y) / (card.h * 0.22));
      blendOver(dst, 240, 249, 255, tTop * 0.14);
    }
  }

  // Outer machined rim stroke.
  const dOuter = Math.abs(
    sdRoundedRect(u, v, outerRim.x, outerRim.y, outerRim.w, outerRim.h, outerRim.rx)
  );
  if (dOuter <= outerRim.width * 0.5) {
    const tRim = clamp01((v - outerRim.y) / outerRim.h);
    const rimCol = sampleStops(palette.rimOuter, tRim);
    blendOver(dst, rimCol.r, rimCol.g, rimCol.b, rimCol.a);
  }
}

function rasterizeIcon(size, palette) {
  const scene = buildSceneConfig(size);
  const rgba = Buffer.alloc(size * size * 4);
  const sub = [0, 0, 0, 0];
  const invSamples = 1 / (SUPERSAMPLE * SUPERSAMPLE);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        const v = ((py + (sy + 0.5) / SUPERSAMPLE) / size) * VIEWBOX;
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const u = ((px + (sx + 0.5) / SUPERSAMPLE) / size) * VIEWBOX;
          sampleScene(u, v, scene, palette, sub);
          accR += sub[0];
          accG += sub[1];
          accB += sub[2];
          accA += sub[3];
        }
      }

      const outA = accA * invSamples;
      const offset = (py * size + px) * 4;
      if (outA > 1e-5) {
        const invA = 1 / outA;
        rgba[offset] = Math.min(255, Math.max(0, Math.round(accR * invSamples * invA * 255)));
        rgba[offset + 1] = Math.min(255, Math.max(0, Math.round(accG * invSamples * invA * 255)));
        rgba[offset + 2] = Math.min(255, Math.max(0, Math.round(accB * invSamples * invA * 255)));
        rgba[offset + 3] = Math.min(255, Math.max(0, Math.round(outA * 255)));
      }
    }
  }

  return rgba;
}

// Precomputed IEEE 802.3 CRC-32 lookup table for PNG chunks.
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let bit = 0; bit < 8; bit += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buffers) {
  let c = 0xffffffff;
  for (const buf of buffers) {
    for (let i = 0; i < buf.length; i += 1) {
      c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32([typeBuf, data]), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive (none)
  ihdr[12] = 0; // interlace: none

  const rowBytes = width * 4;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const dstRow = y * (rowBytes + 1);
    raw[dstRow] = 0; // filter type 0 (None)
    rgba.copy(raw, dstRow + 1, y * rowBytes, (y + 1) * rowBytes);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeDibBgra(size, rgba) {
  const headerSize = 40;
  const pixelBytes = size * size * 4;
  const maskRowBytes = Math.ceil(size / 32) * 4;
  const maskBytes = maskRowBytes * size;

  const header = Buffer.alloc(headerSize);
  header.writeUInt32LE(headerSize, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression (BI_RGB)
  header.writeUInt32LE(pixelBytes + maskBytes, 20); // biSizeImage

  const xorData = Buffer.alloc(pixelBytes);
  const andMask = Buffer.alloc(maskBytes);

  for (let y = 0; y < size; y += 1) {
    const srcY = size - 1 - y; // bottom-up DIB scanline order
    const maskRowOffset = y * maskRowBytes;
    for (let x = 0; x < size; x += 1) {
      const srcOff = (srcY * size + x) * 4;
      const dstOff = (y * size + x) * 4;
      const r = rgba[srcOff];
      const g = rgba[srcOff + 1];
      const b = rgba[srcOff + 2];
      const a = rgba[srcOff + 3];

      xorData[dstOff] = b;
      xorData[dstOff + 1] = g;
      xorData[dstOff + 2] = r;
      xorData[dstOff + 3] = a;

      if (a < 128) {
        andMask[maskRowOffset + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return Buffer.concat([header, xorData, andMask]);
}

function buildIcoBuffer(entries) {
  const dirHeader = Buffer.alloc(6);
  dirHeader.writeUInt16LE(0, 0); // reserved
  dirHeader.writeUInt16LE(1, 2); // type: ICO
  dirHeader.writeUInt16LE(entries.length, 4); // count

  const dirEntries = [];
  let imageOffset = 6 + entries.length * 16;

  for (const entry of entries) {
    const buf = Buffer.alloc(16);
    buf[0] = entry.size >= 256 ? 0 : entry.size; // width
    buf[1] = entry.size >= 256 ? 0 : entry.size; // height
    buf[2] = 0; // colorCount
    buf[3] = 0; // reserved
    buf.writeUInt16LE(1, 4); // planes
    buf.writeUInt16LE(32, 6); // bitCount
    buf.writeUInt32LE(entry.payload.length, 8); // bytesInRes
    buf.writeUInt32LE(imageOffset, 12); // imageOffset
    dirEntries.push(buf);
    imageOffset += entry.payload.length;
  }

  return Buffer.concat([dirHeader, ...dirEntries, ...entries.map((e) => e.payload)]);
}

function main() {
  const palette = loadPaletteFromSvg();
  const entries = ICON_SIZES.map((size) => {
    const rgba = rasterizeIcon(size, palette);
    const payload = size === 256 ? encodePngRgba(size, size, rgba) : encodeDibBgra(size, rgba);
    return {
      size,
      format: size === 256 ? 'PNG-32' : 'DIB-32',
      payload,
    };
  });

  const icoBuffer = buildIcoBuffer(entries);
  fs.mkdirSync(path.dirname(OUTPUT_ICO_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_ICO_PATH, icoBuffer);

  const summary = entries
    .map((e) => `${e.size}x${e.size} (${e.format}, ${e.payload.length} B)`)
    .join(', ');
  console.log(`Generated ${OUTPUT_ICO_PATH} (${icoBuffer.length} bytes): ${summary}`);
}

main();
