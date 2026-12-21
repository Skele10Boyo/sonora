import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGroundProjector,
  buildCrosswalkBars,
  computeBladeSignBox,
  computeTowerBounds,
  fitFontToBox,
  sortEntitiesBackToFront,
} from '../app/renderer/cinematic-layout.js';

test('createGroundProjector maps near ground to bottom edge and shrinks strictly with distance', () => {
  const proj = createGroundProjector({ w: 1440, h: 900, horizonY: 576, vpX: 720, camHeight: 4.2, zNear: 3.2 });
  const near = proj.project(0, 3.2, 0);
  const mid = proj.project(0, 12.0, 0);
  const far = proj.project(0, 40.0, 0);

  assert.ok(Math.abs(near.y - 900) < 0.01, 'zNear maps strictly to bottom of canvas');
  assert.ok(near.y > mid.y && mid.y > far.y && far.y > 576, 'screen Y decreases monotonically toward horizon');
  assert.ok(near.scale > mid.scale && mid.scale > far.scale, 'projected scale shrinks monotonically with depth');
  assert.equal(near.x, 720, 'centerline gx=0 projects to vanishing point X');
});

test('buildCrosswalkBars generates exact non-overlapping world-space quads for both straight and diagonal crossings', () => {
  const straight = buildCrosswalkBars({ x0: -8.5, z0: 9.5, x1: 8.5, z1: 9.5, stripeDepth: 3.4, barWidth: 0.65, barPitch: 1.3 });
  assert.ok(straight.length >= 10, 'straight crosswalk produces dense parallel zebra bars');
  for (const bar of straight) {
    assert.equal(bar.length, 4);
    for (const [gx, gz] of bar) {
      assert.ok(gx >= -9.0 && gx <= 9.0);
      assert.ok(gz >= 7.5 && gz <= 11.5);
    }
  }

  const diag = buildCrosswalkBars({ x0: -7.5, z0: 15.0, x1: 7.5, z1: 24.5, stripeDepth: 3.0, barWidth: 0.65, barPitch: 1.3 });
  assert.ok(diag.length >= 10, 'diagonal scramble crosswalk produces dense aligned zebra bars');
  // Verify bars advance smoothly in both +x and +z along the diagonal
  assert.ok(diag[diag.length - 1][0][0] > diag[0][0][0]);
  assert.ok(diag[diag.length - 1][0][1] > diag[0][0][1]);
});

test('computeBladeSignBox strictly clamps signage inside alley corridor and above traffic gantry', () => {
  const leftSign = computeBladeSignBox({
    anchorX: 360,
    dir: 1,
    topY: 200,
    desiredW: 28,
    desiredH: 260,
    clearanceEdgeX: 392,
    maxBottomY: 420,
    bracketLen: 5,
    gapPad: 6,
  });
  assert.equal(leftSign.visible, true);
  assert.ok(leftSign.x >= 365, 'respects bracket offset from anchor');
  assert.ok(leftSign.x + leftSign.w <= 386, 'never touches neighboring building edge');
  assert.ok(leftSign.y + leftSign.h <= 420, 'never overlaps traffic gantry ceiling');

  const rightSign = computeBladeSignBox({
    anchorX: 1080,
    dir: -1,
    topY: 200,
    desiredW: 28,
    desiredH: 240,
    clearanceEdgeX: 1048,
    maxBottomY: 420,
    bracketLen: 5,
    gapPad: 6,
  });
  assert.equal(rightSign.visible, true);
  assert.ok(rightSign.x >= 1054, 'never touches left neighbor edge');
  assert.ok(rightSign.x + rightSign.w <= 1075, 'respects bracket offset from right anchor');
});

test('computeTowerBounds accounts for receding perspective side walls to prevent hologram occlusion', () => {
  const rightOuter = computeTowerBounds(1280, 180, 0.22, false);
  const rightInner = computeTowerBounds(1100, 115, 0.22, false);
  assert.ok(rightOuter.totalLeft > rightInner.frontRight, 'outer right tower side wall stays strictly clear of inner tower front facade');
});

test('fitFontToBox scales font down until measured width fits strictly inside box', () => {
  const mockCtx = {
    font: '',
    measureText(str) {
      const m = this.font.match(/(\d+(?:\.\d+)?)px/);
      const px = m ? parseFloat(m[1]) : 12;
      return { width: str.length * px * 0.72 };
    },
  };
  const maxW = 120;
  const size = fitFontToBox(mockCtx, '渋谷センター街 // SCRAMBLE 24H', maxW, 24);
  assert.ok(size >= 7 && size <= 24);
  assert.ok(mockCtx.measureText('渋谷センター街 // SCRAMBLE 24H').width <= maxW, 'fitted text never overflows box width');
});

test('sortEntitiesBackToFront orders entities strictly far-to-near by depth Z', () => {
  const sorted = sortEntitiesBackToFront([{ id: 'near', z: 5 }, { id: 'far', z: 24 }, { id: 'mid', z: 12 }]);
  assert.deepEqual(sorted.map((e) => e.id), ['far', 'mid', 'near']);
});
