import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuTimerQueryRing } from '../app/renderer/cinema-engine.js';
import { DeckPlateCache, resolveCanvasDpr } from '../app/renderer/deck-plate-cache.js';
import { TransientQuantumDetector, TransientWorkletLatch } from '../app/renderer/transient-worklet.js';
import { AudioBallisticsDriver, SCALE_TIERS } from '../app/renderer/audio-ballistics.js';

function createMockTimerGl({ disjoint = false, readyAfter = 2, elapsedNs = 4_200_000 } = {}) {
  let seq = 1;
  let calls = 0;
  let deleted = 0;
  const queries = new Map();
  let disjointFlag = disjoint;

  const ext = {
    TIME_ELAPSED_EXT: 0x88bf,
    GPU_DISJOINT_EXT: 0x8fbb,
  };
  const gl = {
    QUERY_RESULT_AVAILABLE: 0x8867,
    QUERY_RESULT: 0x8866,
    getExtension(name) {
      return name === 'EXT_disjoint_timer_query_webgl2' ? ext : null;
    },
    getParameter(p) {
      if (p === ext.GPU_DISJOINT_EXT) {
        const v = disjointFlag;
        disjointFlag = false;
        return v;
      }
      return null;
    },
    createQuery() {
      const q = { id: seq++, createdAt: calls, active: false, ended: false };
      queries.set(q.id, q);
      return q;
    },
    beginQuery(target, q) {
      assert.equal(target, ext.TIME_ELAPSED_EXT);
      q.active = true;
    },
    endQuery(target) {
      assert.equal(target, ext.TIME_ELAPSED_EXT);
      calls++;
    },
    getQueryParameter(q, pname) {
      if (pname === gl.QUERY_RESULT_AVAILABLE) return (calls - q.createdAt) >= readyAfter;
      if (pname === gl.QUERY_RESULT) return elapsedNs;
      return null;
    },
    deleteQuery(q) {
      deleted++;
      queries.delete(q.id);
    },
  };
  return {
    gl,
    setDisjoint(v) { disjointFlag = v; },
    getDeleted: () => deleted,
    getPendingCount: () => queries.size,
  };
}

test('GpuTimerQueryRing handles 5-slot non-blocking polls, disjoint discard, reset, and software-GL fallback', () => {
  const mock = createMockTimerGl({ readyAfter: 2, elapsedNs: 3_500_000 });
  const ring = new GpuTimerQueryRing(null, { capacity: 5 });
  ring.attach(mock.gl, { disabled: false });
  assert.equal(ring.supported, true);

  // Fill slots non-blockingly and verify capacity skip does not stall
  let startedCount = 0;
  for (let i = 0; i < 8; i++) {
    if (ring.begin()) {
      startedCount++;
      ring.end();
    }
  }
  assert.ok(startedCount >= 5, 'ring should start queries without stalling');
  assert.equal(ring.timingSource, 'gpu-timer');
  assert.equal(ring.hasSample, true);
  assert.ok(ring.gpuMs > 3.0 && ring.gpuMs < 4.0, `expected ~3.5ms EMA, got ${ring.gpuMs}`);

  // Disjoint event discards queued sample and increments disjointCount
  const prevDisjoint = ring.disjointCount;
  mock.setDisjoint(true);
  ring.poll();
  assert.equal(ring.disjointCount, prevDisjoint + 1);

  // Software GL disables GPU timer and seamlessly falls back to CPU EMA
  const softRing = new GpuTimerQueryRing(null, { capacity: 5 });
  softRing.attach(mock.gl, { disabled: true });
  softRing.recordCpu(11.4);
  assert.equal(softRing.supported, false);
  assert.equal(softRing.timingSource, 'cpu-ema');
  assert.ok(softRing.cpuMs > 0);
  assert.equal(softRing.begin(), false);

  ring.reset();
  assert.ok(mock.getDeleted() > 0, 'reset must delete created queries');
});

test('DeckPlateCache enforces bounded LRU eviction, canvas reuse, HiDPI identity blit, invalidate, and clear', () => {
  let created = 0;
  const blits = [];
  const makeCanvas = () => {
    created++;
    const state = { transform: [1, 0, 0, 1, 0, 0] };
    return {
      width: 1,
      height: 1,
      getContext() {
        return {
          setTransform(...args) { state.transform = args; },
          clearRect() {},
          save() {},
          restore() {},
          drawImage(src, x, y) { blits.push({ src, x, y, transform: [...state.transform] }); },
        };
      },
    };
  };

  const cache = new DeckPlateCache({ maxEntries: 6, canvasFactory: makeCanvas });
  for (let i = 0; i < 6; i++) {
    const e = cache.getOrRender({ presetId: `deck-${i}`, w: 200, h: 100, dpr: 2, variantKey: 'a' }, () => {});
    assert.equal(e.hit, false);
    assert.equal(e.pixelWidth, 400);
    assert.equal(e.pixelHeight, 200);
  }
  assert.equal(created, 6);
  assert.equal(cache.getStats().size, 6);

  // Warm hit on deck-0 promotes it to MRU so deck-1 becomes LRU victim
  const hit0 = cache.getOrRender({ presetId: 'deck-0', w: 200, h: 100, dpr: 2, variantKey: 'a' }, () => {});
  assert.equal(hit0.hit, true);

  // 7th distinct entry evicts deck-1 and reuses its canvas DOM node
  const e6 = cache.getOrRender({ presetId: 'deck-6', w: 200, h: 100, dpr: 2, variantKey: 'a' }, () => {});
  assert.equal(e6.hit, false);
  assert.equal(created, 6, 'LRU eviction must reuse canvas element');
  assert.equal(cache.getStats().evictions, 1);

  const re1 = cache.getOrRender({ presetId: 'deck-1', w: 200, h: 100, dpr: 2, variantKey: 'a' }, () => {});
  assert.equal(re1.hit, false, 'evicted deck-1 must miss on reload');

  // HiDPI identity-transform blit
  const targetCtx = makeCanvas().getContext('2d');
  cache.blit(targetCtx, hit0);
  assert.deepEqual(blits[0].transform, [1, 0, 0, 1, 0, 0], 'blit must use exact 1:1 physical pixel transform');

  cache.invalidate('deck-0');
  assert.equal(cache.getOrRender({ presetId: 'deck-0', w: 200, h: 100, dpr: 2, variantKey: 'a' }, () => {}).hit, false);
  cache.clear();
  assert.equal(cache.getStats().size, 0);
  assert.equal(resolveCanvasDpr({ getTransform: () => ({ a: 2.5 }) }), 2.5);
});

test('TransientQuantumDetector + TransientWorkletLatch feed AudioBallisticsDriver live but not deterministically', () => {
  const det = new TransientQuantumDetector(48000);
  const latch = new TransientWorkletLatch();
  const block = new Float32Array(128);
  for (let i = 0; i < 128; i++) block[i] = Math.sin((2 * Math.PI * 80 * i) / 48000) * 0.9;
  det.processBlock(block, block);
  const packet = new Float32Array(10);
  assert.equal(det.consume(packet), packet);
  assert.ok(packet[0] > 0.5, `expected broadband peak > 0.5, got ${packet[0]}`);
  latch.ingest(packet);

  const driver = new AudioBallisticsDriver(SCALE_TIERS.TIER_3_OPTICAL);
  const refDriver = new AudioBallisticsDriver(SCALE_TIERS.TIER_3_OPTICAL);
  driver.attachTransientLatch(latch);
  const quiet = {
    bass: 0.02, mid: 0.02, high: 0.02, rmsLin: 0.01,
    freqMain: new Uint8Array(256),
    specSmooth: new Float32Array(256),
  };

  // Deterministic frame MUST ignore attached live latch identically to an unlatched driver
  const refState = refDriver.update({ ...quiet, deterministic: true }, 1 / 60);
  const detState = driver.update({ ...quiet, deterministic: true }, 1 / 60);
  const detFast = detState.fastTransient;
  assert.equal(detFast, refState.fastTransient, 'deterministic frame must ignore live latch completely');

  // Live frame consumes latched 2.67ms transient peak
  const liveState = driver.update(quiet, 1 / 60);
  assert.ok(liveState.fastTransient > detFast + 0.1, `live frame should surge from latched sub-frame transient (${liveState.fastTransient} vs ${detFast})`);
});
