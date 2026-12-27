// Sonora Phase 8 — Showcase Consolidation, 4 Signature 5K Scenes, Dual-FFT, Zero-Copper & UX Verification Suite
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

import { PRESETS, WORLD_3D_PRESETS, CINEMA_3D_PRESETS } from '../app/renderer/presets.js';
import { DELETED_PRESET_REDIRECTS, resolvePresetRedirect } from '../app/renderer/catalog-tiers.js';
import { CINEMA_SCENE_MODES, buildCinemaScene } from '../app/renderer/cinema-scenes.js';
import {
  evaluateChromesthesiaCausticRibbon,
  evaluateHokusaiWaveCrest,
  evaluateAbyssalCausticField,
  evaluateKurokawaAccretionShock,
  evaluateBiophonyNicheStratum,
} from '../app/renderer/cinema-scenes-soundart.js';
import { BUILTIN_AUTOEQ_PROFILES, parseAutoEqText, evaluateAutoEqMagnitudeDb } from '../app/renderer/autoeq-parser.js';
import { InlineDspEngine } from '../app/renderer/inline-dsp-engine.js';
import { LabR128Suite } from '../app/renderer/lab-r128-suite.js';
import { SonoraAudioEngine } from '../app/renderer/audio-engine.js';
import { buildTopoShaders } from '../app/renderer/topo-shaders.js';
import { buildOpticalMatrixShaders } from '../app/renderer/optical-matrix-shaders.js';
import {
  evaluateCompositeEqCurveDb,
  freqToNormX,
  normXToFreq,
  freqToMusicalNote,
  hitTestEqNodes,
} from '../app/renderer/eq-canvas-interaction.js';
import {
  STUDIO_FACTORY_SCENES,
  createStudioScenesBank,
  BarQuantizedSetlistDirector,
} from '../app/renderer/studio-scenes-bank.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const RENDERER = path.join(ROOT, 'app', 'renderer');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripJsComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('Phase 8 catalog is 43 active / 0 archive with purged archive/kymatics/chladni and renamed Horizon Highway', () => {
  assert.equal(ALL_PRESETS.length, 43);
  assert.equal(CINEMA_3D_PRESETS.length, 16);
  assert.equal(CINEMA_SCENE_MODES.length, 16);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'cinema3d').length, 16);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'webgl2').length, 9);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'hardware').length, 18);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'archive').length, 0);

  for (const purged of [
    'app/renderer/archive-loader.js',
    'app/renderer/webgl-shaders-archive.js',
    'app/renderer/cinema-scenes-soundart-v2.js',
    'sonora-archive-webgl.js',
    'sonora-archive-cinema.js',
    'sonora-archive-canvas.js',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, purged)), false, `Purged file must remain deleted: ${purged}`);
  }

  for (const id of ['cin3d-chladni-resonant-monolith', 'cin3d-kymatics-acoustic-levitator']) {
    assert.equal(ALL_PRESETS.some((p) => p.id === id), false);
    assert.equal(DELETED_PRESET_REDIRECTS[id], 'cin3d-chromesthesia-glass-harp');
    assert.equal(resolvePresetRedirect(id, ALL_PRESETS).resolvedId, 'cin3d-chromesthesia-glass-harp');
  }

  const hh = ALL_PRESETS.find((p) => p.id === 'cin3d-vector-highway');
  assert.ok(hh);
  assert.equal(hh.name, 'Horizon Highway');
  assert.equal(/vector/i.test(`${hh.name} ${hh.tag || ''} ${hh.subtitle || ''} ${hh.desc || ''}`), false);
});

test('All 4 Phase 8 signature scenes, relocated glass harp, ferrofluid crown & Horizon Highway pass GLSL3, draw caps, 300f camera lock & dispose', () => {
  const specs = [
    ['chromesthesia-glass-harp', 5],
    ['ferrofluid-crown', 6],
    ['vector-highway', 4],
    ['hokusai-woodblock-crest', 5],
    ['wyland-abyssal-caustics', 5],
    ['kurokawa-unfold-nebula', 5],
    ['biophony-spectral-tapestry', 5],
  ];

  // Minimal Canvas mock so procedural DataTexture/CanvasTexture builders work in Node
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const makeCtx2d = () => {
    const grad = { addColorStop() {} };
    return {
      canvas: { width: 256, height: 256 },
      save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, setTransform() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, arc() {}, rect() {},
      fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {},
      createLinearGradient: () => grad,
      createRadialGradient: () => grad,
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData() {},
    };
  };
  globalThis.document = {
    createElement: () => ({ width: 256, height: 256, style: {}, getContext: () => makeCtx2d() }),
  };
  globalThis.window = { devicePixelRatio: 1 };

  try {
    const makeCtx = (camera, t) => ({
      camera,
      adaptiveDist: 14,
      pixelRatio: 1,
      aspect: 16 / 9,
      width: 1280,
      height: 720,
      time: t,
      simTime: t,
      dt: 1 / 60,
      stageRig: t % 4 | 0,
      colorTintHex: '#38bdf8',
      colorTintStrength: 0.25,
      ballistics: {
        time: t,
        simTime: t,
        slowTime: t * 0.4,
        bass: 0.6,
        mid: 0.45,
        high: 0.35,
        energy: 0.5,
        fastTransient: 0.55,
        punchGroove: 0.5,
        macroEnvelope: 0.5,
        beatPhase: (t * 2) % 1,
        downbeatPulse: Math.exp(-((t * 2) % 1) * 5),
        keyHueDeg: 210,
        keyIndex: 2,
        chroma12: new Float32Array(12).fill(0.45),
        bands64: new Float32Array(64).fill(0.4),
        transients64: new Float32Array(64).fill(0.35),
      },
      audioData: {
        specSmooth: new Float32Array(256).fill(0.35),
        bands64: new Float32Array(64).fill(0.4),
        transients64: new Float32Array(64).fill(0.35),
        chroma12: new Float32Array(12).fill(0.45),
        bpm: 126,
        beatPhase: (t * 2) % 1,
        downbeatPulse: Math.exp(-((t * 2) % 1) * 5),
        keyHueDeg: 210,
        keyIndex: 2,
        rmsLin: 0.3,
      },
    });

    for (const [mode, expectedDraws] of specs) {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 400);
      // Must survive null library without crashing
      const ctrl = buildCinemaScene(mode, scene, null, { isSoftwareGl: true });
      let draws = 0;
      scene.traverse((obj) => {
        if (obj.isMesh || obj.isPoints || obj.isLine || obj.isLineSegments) {
          draws += 1;
          if (obj.material?.isShaderMaterial) {
            assert.equal(obj.material.glslVersion, THREE.GLSL3, `${mode} ShaderMaterial must be GLSL3`);
          }
        }
      });
      assert.equal(draws, expectedDraws, `${mode}: expected ${expectedDraws} draws, got ${draws}`);
      assert.ok(draws <= 6, `${mode}: exceeded 6 draw cap`);

      ctrl.update(makeCtx(camera, 1.0));
      const p0 = camera.position.clone();
      const q0 = camera.quaternion.clone();
      for (let f = 1; f <= 300; f++) {
        ctrl.update(makeCtx(camera, 1.0 + f / 60));
      }
      assert.equal(camera.position.distanceTo(p0), 0, `${mode}: camera position drifted`);
      const qd = Math.max(
        Math.abs(camera.quaternion.x - q0.x),
        Math.abs(camera.quaternion.y - q0.y),
        Math.abs(camera.quaternion.z - q0.z),
        Math.abs(camera.quaternion.w - q0.w),
      );
      assert.equal(qd, 0, `${mode}: camera quaternion drifted`);

      // Idempotent double dispose
      ctrl.dispose();
      ctrl.dispose();
    }
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }

  // Zero-copper source audit on Magnetic Ferrofluid Crown
  const ferroSrc = stripJsComments(read('app/renderer/cinema-scenes-active-legacy.js'));
  assert.doesNotMatch(ferroSrc, /createBrushedCopperCoilMaps|copperCoilMat|copperRimL|copperRimR|brassRing|brassMat|0xcf6834|0xd9a24e|0xff9e3d|0xffa64d/i);

  // Pure-JS evaluators remain finite under normal and hostile inputs
  assert.ok(Number.isFinite(evaluateChromesthesiaCausticRibbon({ bladeIdx: 0, u: 0.5, v: 0.5, chromaVal: NaN, transient: Infinity, keyIndex: 0 }).intensityR));
  assert.ok(Number.isFinite(evaluateHokusaiWaveCrest({ x: 1.2, z: -0.4, time: 2.0, bass: 0.8, transient: 0.6 }).height));
  const wy = evaluateAbyssalCausticField({ x: 0.3, z: 0.7, time: 1.5, beatPhase: 0.2, downbeat: 0.9 });
  assert.ok(Number.isFinite(wy.causticR) && Number.isFinite(wy.causticG) && Number.isFinite(wy.causticB));
  const ku = evaluateKurokawaAccretionShock({ r: 2.4, theta: 1.1, time: 3.0, downbeat: 0.8, transient: 0.4 });
  assert.ok(Number.isFinite(ku.accretionDensity) && Number.isFinite(ku.kelvin));
  const bio = evaluateBiophonyNicheStratum({ bandIdx: 24, historyRow: 12, energy: 0.7 });
  assert.ok(Number.isFinite(bio.elevationY) && typeof bio.stratum === 'string');
});

test('DEM topo-wireframe-valley, continuous 120 Hz holo-voxel-ribbon, and optical beat uniforms satisfy Phase 8 invariants', () => {
  const topo = buildTopoShaders('');
  assert.match(topo.topoWireframeValley3d, /demH\s*\(/);
  assert.match(topo.topoWireframeValley3d, /demSweepRing/);
  assert.match(topo.topoWireframeValley3d, /topoAaDeriv/);
  assert.match(topo.topoWireframeValley3d, /uDownbeatPulse/);
  assert.match(topo.topoWireframeValley3d, /uBeatPhase/);
  assert.doesNotMatch(topo.topoWireframeValley3d, /\bfwidth\s*\(/);

  const webglSrc = stripJsComments(read('app/renderer/webgl-engine.js'));
  assert.match(webglSrc, /vxContinuousBokeh/);
  assert.doesNotMatch(webglSrc, /floor\s*\(\s*(?:t|uTime)\s*\*/);
  assert.match(webglSrc, /uniform\s+float\s+uDownbeatPulse\s*;/);
  assert.match(webglSrc, /uniform\s+float\s+uBeatPhase\s*;/);
  assert.match(webglSrc, /sonora:webgl-context-restored/);

  const opt = buildOpticalMatrixShaders('');
  assert.match(opt.optMonosVioletSurge3d, /uDownbeatPulse/);
  assert.match(opt.optMonosVioletSurge3d, /uBeatPhase/);
  assert.doesNotMatch(read('app/renderer/optical-matrix-shaders.js'), /\bfwidth\s*\(/);
});

test('11 Harman AutoEQ profiles, Dual-FFT transfer/coherence, Pro-Q EQ canvas math, Studio Scenes & Setlist Director pass', () => {
  assert.equal(BUILTIN_AUTOEQ_PROFILES.length, 11);
  const autoEqIds = new Set(BUILTIN_AUTOEQ_PROFILES.map((p) => p.id));
  for (const p of BUILTIN_AUTOEQ_PROFILES) {
    const parsed = parseAutoEqText(p.text, { name: p.name });
    assert.equal(parsed.ok, true);
    assert.ok(parsed.filters.length <= 10 && parsed.preampDb <= 0);
  }

  // Inline analytical transfer: dry exact unity, church drops coherence below off
  const eng = new InlineDspEngine({ audioCtx: null });
  const freqs = new Float32Array([60, 250, 1000, 4000, 12000]);
  const g = new Float32Array(5), ph = new Float32Array(5), coh = new Float32Array(5);
  eng.evaluateAnalyticalTransferSpectrum(freqs, g, ph, coh, { abDry: true });
  assert.ok(g.every((v) => v === 0) && ph.every((v) => v === 0) && coh.every((v) => v === 1));
  eng.evaluateAnalyticalTransferSpectrum(freqs, g, ph, coh, { abDry: false, soundfield: 'church', soundfieldMix: 0.7 });
  assert.ok(coh[2] < 0.99);

  // Synthesize showcase telemetry dry vs wet
  const ae = Object.create(SonoraAudioEngine.prototype);
  ae.ctx = { sampleRate: 48000, state: 'suspended' };
  ae.inlineDsp = eng;
  ae.transferSampleRate = 48000;
  ae.floatDbPre = new Float32Array(1024);
  ae.floatDbPost = new Float32Array(1024);
  ae.timePre = new Float32Array(2048);
  ae.timePost = new Float32Array(2048);
  const dryTf = ae.synthesizeTransferShowcaseTelemetry({ masterBypass: true }, 1.2);
  const lab = new LabR128Suite();
  assert.equal(dryTf.timePre.length, 2048);
  assert.equal(dryTf.timePost.length, 2048);
  assert.ok(dryTf.timePre.every(Number.isFinite) && dryTf.timePost.every(Number.isFinite));
  assert.ok(lab);

  // EQ Canvas math parity
  const nx = freqToNormX(1000);
  assert.ok(Math.abs(normXToFreq(nx) - 1000) < 1.0);
  assert.equal(freqToMusicalNote(440), 'A4');
  const flatDb = evaluateCompositeEqCurveDb([{ type: 'peaking', freq: 1000, gainDb: 0, q: 1.0 }], 1000, 48000);
  assert.equal(flatDb, 0);
  const autoProfile = parseAutoEqText(BUILTIN_AUTOEQ_PROFILES[0].text, { name: BUILTIN_AUTOEQ_PROFILES[0].name });
  const autoDb1k = evaluateAutoEqMagnitudeDb(autoProfile, 1000, 48000);
  assert.ok(Number.isFinite(autoDb1k));
  assert.equal(hitTestEqNodes([{ freq: 1000, gainDb: 0 }], nx * 460, 62, 460, 124, 16), 0);

  // 8 Studio Showcase Scenes point strictly to active 43 presets & valid 11 AutoEQ IDs
  assert.equal(STUDIO_FACTORY_SCENES.length, 8);
  const activeIds = new Set(ALL_PRESETS.map((p) => p.id));
  for (const sc of STUDIO_FACTORY_SCENES) {
    assert.ok(activeIds.has(sc.presetId), `Factory scene ${sc.id} points to invalid preset ${sc.presetId}`);
    if (sc.calEqProfileId) {
      assert.ok(autoEqIds.has(sc.calEqProfileId), `Factory scene ${sc.id} points to invalid AutoEQ ${sc.calEqProfileId}`);
    }
  }

  let savedBlob = null;
  const bank = createStudioScenesBank({ loadJson: () => savedBlob, saveJson: (v) => { savedBlob = v; } });
  bank.saveScene(0, { presetId: 'cin3d-ferrofluid-crown', soundfield: 'studio' }, 'Custom Ferro');
  assert.equal(bank.getScene(0).presetId, 'cin3d-ferrofluid-crown');
  bank.resetAll();
  assert.equal(bank.getScene(0).presetId, STUDIO_FACTORY_SCENES[0].presetId);

  // Setlist Director 8-bar boundary advance + debounce
  const dir = new BarQuantizedSetlistDirector({ intervalBars: 8, slotCount: 8, minBeatGapMs: 190 });
  let triggers = 0;
  for (let b = 0; b < 32; b++) {
    const t = b * 500;
    const res1 = dir.step({ beatPhase: 0.9, downbeatPulse: 0.1, nowMs: t });
    const res2 = dir.step({ beatPhase: 0.05, downbeatPulse: 0.95, nowMs: t + 20 });
    const resDup = dir.step({ beatPhase: 0.04, downbeatPulse: 0.96, nowMs: t + 40 });
    if (res1.triggeredSlotIdx !== null) triggers++;
    if (res2.triggeredSlotIdx !== null) triggers++;
    assert.equal(resDup.triggeredSlotIdx, null, 'Debounce must ignore duplicate beat within 190ms');
  }
  assert.equal(triggers, 1);

  // Release checklist exists
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'SHOWCASE_TOUR_AND_RELEASE_CHECKLIST.md')));
});

test('Headless Chromium gate: 120 FPS holo-voxel-ribbon continuity, 0% copper ferrofluid-crown, topo sweep delta & UI zero-archive', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const candidates = ['/opt/pyenv/versions/3.12.16/bin/python3', 'python3'];
  let pyBin = null;
  for (const bin of candidates) {
    const probe = spawnSync(bin, ['-c', 'import playwright, PIL'], { encoding: 'utf8' });
    if (probe.status === 0) {
      pyBin = bin;
      break;
    }
  }
  if (!pyBin) {
    t.skip('Python Playwright/PIL unavailable in this environment');
    return;
  }

  const pyScript = `
import io, json, socket, subprocess, time, urllib.request
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(${JSON.stringify(ROOT)})
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]

url = f"http://127.0.0.1:{port}/sonora-standalone.html?profile=ci-software"
import os
env = os.environ.copy()
env["PORT"] = str(port)
srv = subprocess.Popen(["node", "server.mjs"], cwd=str(root), env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    t0 = time.time()
    ok = False
    while time.time() - t0 < 15:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    ok = True
                    break
        except Exception:
            time.sleep(0.15)
    assert ok, "server.mjs did not become ready"

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--enable-webgl2",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--disable-gpu-sandbox",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 480}, device_scale_factor=1)
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("console", lambda msg: errors.append(f"CONSOLE_{msg.type.upper()}: {msg.text}") if msg.type == "error" else None)
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => Boolean(window.__SONORA_BOOT_READY__ && window.sonora)", timeout=60000)
        page.evaluate("() => window.__SONORA_BOOT_READY__")
        page.add_style_tag(content="#emptyCue, .topbar, #dock { display: none !important; }")
        page.evaluate("() => { window.sonora.setColorTint?.('', 0); window.sonora.setEqMode?.('off'); }")

        # 1. Zero-copper pixel hue assertion on Magnetic Ferrofluid Crown (0% Color Tray mix)
        page.evaluate("""() => {
            window.sonora.renderDeterministicFrame('cin3d-ferrofluid-crown', {
                width: 1280, height: 480, energy: 0.85, t: 3.6, freeze: true
            });
        }""")
        page.wait_for_timeout(80)
        f_png = page.screenshot(timeout=30000)
        f_img = Image.open(io.BytesIO(f_png)).convert("RGB")
        fw, fh = f_img.size
        fpx = f_img.load()
        copper_hits = 0
        non_dark = 0
        samples = []
        for y in range(fh):
            for x in range(fw):
                r, g, b = fpx[x, y]
                if max(r, g, b) < 18:
                    continue
                non_dark += 1
                if r > 1.35 * b and g < 0.78 * r:
                    copper_hits += 1
                    if len(samples) < 6:
                        samples.append([x, y, r, g, b])

        # 2. 120 FPS micro-step continuity on holo-voxel-ribbon (24 frames @ dt=1/120 s)
        diffs = []
        prev = None
        for i in range(24):
            ts = 2.0 + i * (1.0 / 120.0)
            page.evaluate(f"""() => {{
                window.sonora.renderDeterministicFrame('holo-voxel-ribbon', {{
                    width: 1280, height: 480, energy: 0.72, t: {ts:.8f}, freeze: true, resetBallistics: false
                }});
            }}""")
            raw = page.screenshot(timeout=20000)
            cur = Image.open(io.BytesIO(raw)).convert("RGB").crop((0, 0, 260, 260))
            if prev is not None:
                p0, p1 = prev.tobytes(), cur.tobytes()
                diffs.append(sum(abs(a - b) for a, b in zip(p0, p1)) / len(p0))
            prev = cur

        # 3. topo-wireframe-valley transient sweep delta
        page.evaluate("""() => {
            window.sonora.renderDeterministicFrame('topo-wireframe-valley', {
                width: 1280, height: 480, energy: 0.18, t: 2.0, freeze: true
            });
        }""")
        t0_img = Image.open(io.BytesIO(page.screenshot(timeout=20000))).convert("RGB")
        page.evaluate("""() => {
            window.sonora.renderDeterministicFrame('topo-wireframe-valley', {
                width: 1280, height: 480, energy: 0.92, t: 2.35, freeze: true
            });
        }""")
        t1_img = Image.open(io.BytesIO(page.screenshot(timeout=20000))).convert("RGB")
        tb0, tb1 = t0_img.tobytes(), t1_img.tobytes()
        topo_diff = sum(abs(a - b) for a, b in zip(tb0, tb1)) / len(tb0)
        topo_luma = sum(tb1) / len(tb1)

        # 4. Zero Archive UI check
        arch = page.evaluate("""() => ({
            hasArchToggle: Boolean(document.getElementById('btnAtlasArchiveToggle') || document.querySelector('[data-dm-archive-toggle]') || document.getElementById('chkShowArchive')),
            hasClassic2d: /Classic 2D Archive/i.test(document.body.innerText || ''),
            has492: /\\b492\\b/.test(document.body.innerText || ''),
        })""")

        browser.close()
    print(json.dumps({
        "errors": errors,
        "copperHits": copper_hits,
        "copperPct": 100.0 * copper_hits / max(1, non_dark),
        "copperSamples": samples,
        "nonDark": non_dark,
        "ribbonSteps": len(diffs),
        "ribbonNonZero": sum(1 for d in diffs if d > 0.0),
        "ribbonMinDiff": min(diffs),
        "topoDiff": topo_diff,
        "topoLuma": topo_luma,
        "arch": arch,
    }))
finally:
    srv.terminate()
    try:
        srv.wait(timeout=5)
    except Exception:
        srv.kill()
`;

  const res = spawnSync(pyBin, ['-c', pyScript], { encoding: 'utf8', timeout: 120000 });
  assert.equal(res.status, 0, `Chromium gate failed: ${res.stderr || res.stdout}`);
  const out = JSON.parse(res.stdout.trim().split('\n').pop());
  assert.deepEqual(out.errors, [], `Browser errors: ${out.errors.join('; ')}`);
  assert.equal(out.copperHits, 0, `Expected 0 copper-hue pixels on ferrofluid-crown, got ${out.copperHits} (${out.copperPct.toFixed(4)}%) samples=${JSON.stringify(out.copperSamples)}`);
  assert.equal(out.ribbonSteps, 23);
  assert.equal(out.ribbonNonZero, 23, `Expected 23/23 continuous 120 Hz steps, got ${out.ribbonNonZero}`);
  assert.ok(out.ribbonMinDiff > 0, `Expected positive minDiff on holo-voxel-ribbon, got ${out.ribbonMinDiff}`);
  assert.ok(out.topoLuma > 1.0, `Expected non-black topo-wireframe-valley render, got luma ${out.topoLuma}`);
  assert.ok(out.topoDiff > 0.5, `Expected positive topo-wireframe-valley sweep delta, got ${out.topoDiff}`);
  assert.equal(out.arch.hasArchToggle, false);
  assert.equal(out.arch.hasClassic2d, false);
  assert.equal(out.arch.has492, false);
});
