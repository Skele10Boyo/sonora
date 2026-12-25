import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isWebGLContextUsable,
  detectSoftwareWebGLFromContext,
  patchShaderPrecisionFormat,
  acquireSafeWebGL2Context,
  acquireSafeWebGL1Context,
} from '../app/renderer/webgl-context-guard.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockGl({
  lost = false,
  version = 'WebGL 2.0 (OpenGL ES 3.0 Metal - Apple M3)',
  renderer = 'Apple M3 GPU',
  precisionNull = false,
} = {}) {
  const gl = {
    VERSION: 0x1f02,
    RENDERER: 0x1f01,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    HIGH_FLOAT: 0x8df2,
    MEDIUM_FLOAT: 0x8df1,
    LOW_FLOAT: 0x8df0,
    HIGH_INT: 0x8df5,
    MEDIUM_INT: 0x8df4,
    LOW_INT: 0x8df3,
    isContextLost: () => lost,
    getParameter: (p) => {
      if (p === 0x1f02) return version;
      if (p === 0x1f01 || p === 0x9246) return renderer;
      return null;
    },
    getExtension: (name) => {
      if (name === 'WEBGL_debug_renderer_info') {
        return { UNMASKED_RENDERER_WEBGL: 0x9246 };
      }
      return null;
    },
    getShaderPrecisionFormat: () => {
      if (precisionNull) return null;
      return { rangeMin: 127, rangeMax: 127, precision: 23 };
    },
  };
  return gl;
}

test('isWebGLContextUsable rejects null, lost, and Safari zombie contexts', () => {
  assert.equal(isWebGLContextUsable(null), false);
  assert.equal(isWebGLContextUsable(createMockGl({ lost: true })), false);
  assert.equal(isWebGLContextUsable(createMockGl({ version: null })), false);
  assert.equal(isWebGLContextUsable(createMockGl({ version: '' })), false);
  assert.equal(isWebGLContextUsable(createMockGl()), true);
});

test('patchShaderPrecisionFormat prevents Three.js WebGLCapabilities crash when Safari returns null', () => {
  const safariGl = createMockGl({ precisionNull: true });
  assert.equal(safariGl.getShaderPrecisionFormat(safariGl.VERTEX_SHADER, safariGl.HIGH_FLOAT), null);

  patchShaderPrecisionFormat(safariGl);

  const highF = safariGl.getShaderPrecisionFormat(safariGl.VERTEX_SHADER, safariGl.HIGH_FLOAT);
  const medF = safariGl.getShaderPrecisionFormat(safariGl.FRAGMENT_SHADER, safariGl.MEDIUM_FLOAT);
  const lowF = safariGl.getShaderPrecisionFormat(safariGl.FRAGMENT_SHADER, safariGl.LOW_FLOAT);
  assert.ok(highF && highF.precision === 23 && highF.rangeMin === 127, 'HIGH_FLOAT fallback must satisfy IEEE-754 binary32');
  assert.ok(medF && medF.precision === 10, 'MEDIUM_FLOAT fallback must satisfy WebGL2 minimum');
  assert.ok(lowF && lowF.precision === 8, 'LOW_FLOAT fallback must satisfy WebGL2 minimum');
});

test('acquireSafeWebGL2Context recovers on fresh canvas when high-performance returns lost/zombie context', () => {
  let canvasCount = 0;
  const seenPowerPrefs = [];
  const res = acquireSafeWebGL2Context(() => {
    canvasCount += 1;
    const myIndex = canvasCount;
    return {
      id: `canvas-${myIndex}`,
      getContext: (kind, attrs = {}) => {
        assert.equal(kind, 'webgl2');
        seenPowerPrefs.push(attrs.powerPreference || 'none');
        if (myIndex === 1) {
          // Simulate Safari/WebKit returning a lost/zombie context on high-performance
          return createMockGl({ lost: true, precisionNull: true });
        }
        // Attempt 2 (default powerPreference) returns a live Safari context whose getShaderPrecisionFormat returns null
        return createMockGl({ lost: false, precisionNull: true, renderer: 'Apple GPU' });
      },
    };
  });

  assert.ok(res, 'Should recover on attempt 2');
  assert.equal(res.attempt, 2);
  assert.equal(canvasCount, 2, 'Must allocate a fresh canvas for each fallback attempt');
  assert.deepEqual(seenPowerPrefs, ['high-performance', 'default']);
  assert.equal(res.isSoftwareGl, false);
  // Patched getShaderPrecisionFormat must never return null
  const fmt = res.gl.getShaderPrecisionFormat(res.gl.VERTEX_SHADER, res.gl.HIGH_FLOAT);
  assert.ok(fmt && fmt.precision > 0);
});

test('detectSoftwareWebGLFromContext identifies SwiftShader inline without allocating a probe context', () => {
  const swGl = createMockGl({ renderer: 'Google SwiftShader' });
  const hwGl = createMockGl({ renderer: 'Apple M3 Max' });
  assert.equal(detectSoftwareWebGLFromContext(swGl), true);
  assert.equal(detectSoftwareWebGLFromContext(hwGl), false);
});

test('acquireSafeWebGL2Context and acquireSafeWebGL1Context return null cleanly when WebGL is disabled', () => {
  const res2 = acquireSafeWebGL2Context(() => ({ getContext: () => null }));
  const res1 = acquireSafeWebGL1Context(() => ({ getContext: () => null }));
  assert.equal(res2, null);
  assert.equal(res1, null);
});

test('cinema-engine.js eliminates sacrificial probe context and passes validated context to THREE.WebGLRenderer', () => {
  const src = read('app/renderer/cinema-engine.js');
  assert.doesNotMatch(src, /function detectSoftwareWebGL\(/, 'Must not use sacrificial probe canvas before WebGLRenderer');
  assert.match(src, /acquireSafeWebGL2Context\(/, 'Must acquire validated WebGL2 context via webgl-context-guard');
  assert.match(src, /new THREE\.WebGLRenderer\(\{[\s\S]*?context:\s*gl\b/, 'Must pass validated gl context directly to THREE.WebGLRenderer');
});
