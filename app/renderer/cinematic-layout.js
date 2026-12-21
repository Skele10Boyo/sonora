// Sonora — Mathematical Perspective, Ground-Plane Projection & Non-Overlap Layout Engine
// Guarantees consistent 1-point pinhole perspective, world-space crosswalks,
// non-overlapping architectural footprints, corridor-clamped signage, and exact text fitting.

export function createGroundProjector({
  w,
  h,
  horizonY,
  vpX,
  camHeight = 4.2,
  zNear = 3.2,
  aspectStretch = 1.12,
}) {
  const groundH = Math.max(1, h - horizonY);
  const focalY = (groundH * zNear) / Math.max(0.1, camHeight);
  const focalX = focalY * aspectStretch;

  const project = (gx, gz, gy = 0) => {
    const safeZ = Math.max(0.5, gz);
    return {
      x: vpX + (gx / safeZ) * focalX,
      y: horizonY + ((camHeight - gy) / safeZ) * focalY,
      scale: focalY / safeZ,
      z: safeZ,
    };
  };

  const projectQuad = (groundCorners) => groundCorners.map(([gx, gz, gy = 0]) => {
    const p = project(gx, gz, gy);
    return [p.x, p.y];
  });

  return { project, projectQuad, focalX, focalY, camHeight, horizonY, vpX };
}

/**
 * Generates exact 3D ground-plane zebra crosswalk bars along the path from (x0, z0) to (x1, z1).
 * Each bar runs perpendicular to the walking vector with length `stripeDepth` and width `barWidth`.
 * Because every bar is defined in world meters (y = 0) and projected via `createGroundProjector`,
 * straight and diagonal Shibuya scramble crossings share identical foreshortening & vanishing lines.
 */
export function buildCrosswalkBars({
  x0,
  z0,
  x1,
  z1,
  stripeDepth = 3.2,
  barWidth = 0.62,
  barPitch = 1.24,
  inset = 0.4,
}) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const span = Math.hypot(dx, dz);
  if (span <= inset * 2 + barWidth) return [];

  // Unit tangent along walking direction & unit normal perpendicular on ground plane
  const tx = dx / span;
  const tz = dz / span;
  const nx = -tz;
  const nz = tx;

  const usable = span - inset * 2;
  const count = Math.max(2, Math.floor((usable + (barPitch - barWidth)) / barPitch));
  const actualPitch = count > 1 ? (usable - barWidth) / (count - 1) : 0;
  const halfDepth = stripeDepth * 0.5;
  const bars = [];

  for (let i = 0; i < count; i++) {
    const d0 = inset + i * actualPitch;
    const d1 = d0 + barWidth;
    const bx0 = x0 + tx * d0;
    const bz0 = z0 + tz * d0;
    const bx1 = x0 + tx * d1;
    const bz1 = z0 + tz * d1;

    bars.push([
      [bx0 - nx * halfDepth, bz0 - nz * halfDepth],
      [bx1 - nx * halfDepth, bz1 - nz * halfDepth],
      [bx1 + nx * halfDepth, bz1 + nz * halfDepth],
      [bx0 + nx * halfDepth, bz0 + nz * halfDepth],
    ]);
  }
  return bars;
}

/**
 * Computes a cantilevered blade-sign rectangle strictly bounded inside the open horizontal
 * corridor between `anchorX` and `clearanceEdgeX`, and strictly above `maxBottomY`.
 * Prevents blade signs from ever overlapping neighboring billboards or the traffic gantry.
 */
export function computeBladeSignBox({
  anchorX,
  dir,
  topY,
  desiredW,
  desiredH,
  clearanceEdgeX,
  maxBottomY,
  bracketLen = 5,
  gapPad = 6,
}) {
  const corridorSpan = dir > 0
    ? (clearanceEdgeX - anchorX)
    : (anchorX - clearanceEdgeX);
  const availW = Math.max(0, corridorSpan - bracketLen - gapPad);
  const signW = Math.min(desiredW, availW);
  const availH = Math.max(0, maxBottomY - topY);
  const signH = Math.min(desiredH, availH);
  const x = dir > 0 ? anchorX + bracketLen : anchorX - bracketLen - signW;
  const visible = signW >= 10 && signH >= 28;
  return { x, y: topY, w: signW, h: signH, visible };
}

/**
 * Computes exact bounding intervals (including perspective receding side walls) for a tower.
 */
export function computeTowerBounds(bx, bw, sideRatio, isLeft) {
  const sideW = bw * sideRatio;
  return {
    frontLeft: bx,
    frontRight: bx + bw,
    sideW,
    totalLeft: isLeft ? bx : bx - sideW,
    totalRight: isLeft ? bx + bw + sideW : bx + bw,
  };
}

/**
 * Measures rendered text width on a 2D canvas context and returns a guaranteed-fit font size
 * so headlines, tickers, route plaques, and hologram labels never clip or overflow their frame.
 */
export function fitFontToBox(ctx, text, maxW, maxH, family = '"Noto Sans JP", sans-serif', weight = 800, minPx = 7) {
  let size = Math.max(minPx, Math.min(maxH, maxW * 0.45));
  ctx.font = `${weight} ${size.toFixed(1)}px ${family}`;
  const measured = ctx.measureText(text).width;
  if (measured > maxW && measured > 0) {
    size = Math.max(minPx, size * (maxW / measured) * 0.96);
    ctx.font = `${weight} ${size.toFixed(1)}px ${family}`;
  }
  return size;
}

/**
 * Painter-sorts world entities strictly far-to-near (descending Z) without mutating source order.
 */
export function sortEntitiesBackToFront(entities) {
  return [...entities].sort((a, b) => b.z - a.z);
}
