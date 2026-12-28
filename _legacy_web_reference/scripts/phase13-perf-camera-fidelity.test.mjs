// Sonora — Phase 13 Performance, Smart Native Resolution, Zero-Drift StudioCameraRig & CAD Fidelity Tests
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';
import { buildTierAuditReport } from '../app/renderer/catalog-tiers.js';
import { KEYBOARD_SHORTCUT_REGISTRY } from '../app/renderer/shortcut-registry.js';
import { computeSmartNativeDpr } from '../app/renderer/cinema-engine.js';
import { computeReflectionResolution } from '../app/renderer/planar-reflection.js';
import { detectIntegratedGpuAdapter } from '../app/renderer/system-diagnostics.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function resolvePlaywrightPython() {
  const candidates = ['/tmp/pw-venv/bin/python', 'python3', 'python'];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-c', 'import playwright.sync_api'], { stdio: 'ignore' });
      return bin;
    } catch {
      // try next
    }
  }
  return null;
}

test('Phase 13 unit invariants: Smart Native DPR, 1920x720 reflection cap, iGPU warning, 100% T3 catalog, zero CSS blur, R/Shift+R', () => {
  // Smart native DPR scaling
  assert.equal(computeSmartNativeDpr(2.0, 5120, false), 1.0);
  assert.equal(computeSmartNativeDpr(2.0, 3840, false), 1.0);
  assert.equal(computeSmartNativeDpr(2.0, 3440, false), 1.25);
  assert.equal(computeSmartNativeDpr(2.0, 1920, false), 1.5);
  assert.ok(computeSmartNativeDpr(2.0, 5120, true) <= 1.0);

  // Reflection caps
  assert.deepEqual(
    { w: computeReflectionResolution(5120, 1440, 0, false).width, h: computeReflectionResolution(5120, 1440, 0, false).height },
    { w: 1920, h: 540 }
  );
  assert.deepEqual(
    { w: computeReflectionResolution(3840, 2160, 0, false).width, h: computeReflectionResolution(3840, 2160, 0, false).height },
    { w: 1280, h: 720 }
  );
  const swRef = computeReflectionResolution(1920, 1080, 0, true);
  assert.ok(swRef.width <= 640 && swRef.height <= 360);

  // Integrated vs discrete GPU adapter detection
  assert.equal(detectIntegratedGpuAdapter('AMD Radeon(TM) Graphics', 'win32').isIntegrated, true);
  assert.ok(detectIntegratedGpuAdapter('AMD Radeon(TM) Graphics', 'win32').warning);
  assert.equal(detectIntegratedGpuAdapter('NVIDIA GeForce RTX 4090', 'win32').isIntegrated, false);
  assert.equal(detectIntegratedGpuAdapter('NVIDIA GeForce RTX 4090', 'win32').warning, null);

  // 100% T3 catalog & UPGRADE_QUEUE sync
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const report = buildTierAuditReport(all);
  const queueDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'UPGRADE_QUEUE.json'), 'utf8'));
  assert.deepEqual(report.physicalScaleTiers, { 1: 0, 2: 0, 3: all.length });
  assert.deepEqual(queueDoc.physicalScaleTiers, { 1: 0, 2: 0, 3: all.length });
  assert.equal(report.totalPresets, 56);
  assert.equal(all.find((p) => p.id === 'cin3d-sony-turntable')?.qualityScore, 9.95);
  assert.equal(all.find((p) => p.id === 'cin3d-ferrofluid-crown')?.qualityScore, 9.95);
  assert.equal(all.find((p) => p.id === 'cin3d-supernova-pulsar')?.qualityScore, 9.85);
  for (const wp of all.filter((p) => p.tier === 'webgl2')) {
    assert.ok(wp.qualityScore >= 9.4, `Expected webgl2 preset ${wp.id} score >= 9.4, got ${wp.qualityScore}`);
  }

  // Shortcut registry: R resets camera, Shift+R randomizes
  const resetEntry = KEYBOARD_SHORTCUT_REGISTRY.find((s) => s.id === 'vis-reset-camera');
  const randomEntry = KEYBOARD_SHORTCUT_REGISTRY.find((s) => s.id === 'nav-random');
  assert.ok(resetEntry && resetEntry.combo === 'R' && resetEntry.shift === false);
  assert.ok(randomEntry && randomEntry.combo === 'Shift+R' && randomEntry.shift === true);

  // Zero blur() backdrop-filter declarations in styles.css
  const styles = fs.readFileSync(path.join(ROOT, 'app', 'renderer', 'styles.css'), 'utf8');
  assert.doesNotMatch(styles, /backdrop-filter:\s*blur\(/i, 'styles.css must contain zero backdrop-filter: blur(...) rules');

  // Contract <= 55 lines & pure CRLF on Build-Sonora-Installer.cmd
  const contractLines = fs.readFileSync(path.join(ROOT, 'docs', 'SONORA_EXECUTION_CONTRACT.md'), 'utf8').trimEnd().split('\n').length;
  assert.ok(contractLines <= 55, `SONORA_EXECUTION_CONTRACT.md has ${contractLines} lines (> 55)`);
  const cmd = fs.readFileSync(path.join(ROOT, 'Build-Sonora-Installer.cmd'), 'utf8');
  assert.equal((cmd.match(/(?<!\r)\n/g) || []).length, 0);
  assert.ok(cmd.includes('Sonora v9.2.0'));
});

test('Phase 13 Chromium harness: StudioCameraRig, tonearm yield, 5K DPR cap, 0 texImage2D uploads, ambient/audio gating & CSS blur-free HUD', (t) => {
  const pyBin = resolvePlaywrightPython();
  if (!pyBin) {
    t.skip('Playwright Python not available in this environment');
    return;
  }

  const pyScript = `
import json, math, os, socket, subprocess, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(${JSON.stringify(ROOT)})
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]

url = f"http://127.0.0.1:{port}/sonora-standalone.html?profile=ci-software"
env = os.environ.copy()
env["PORT"] = str(port)
srv = subprocess.Popen(["node", "server.mjs"], cwd=str(root), env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    t0 = time.time()
    ready = False
    while time.time() - t0 < 15:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    ready = True
                    break
        except Exception:
            time.sleep(0.15)
    assert ready, "server.mjs did not become ready"

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )

        # ---- Context A: 640x360 interactive camera, tonearm yield, texImage2D & gating ----
        ctx = browser.new_context(viewport={"width": 640, "height": 360}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: errors.append(f"console.{m.type}: {m.text}")
            if m.type == "error" and "ERR_CONNECTION_REFUSED" not in m.text
            else None,
        )
        # Instrument texImage2D before page scripts execute
        page.add_init_script("""
          window.__TEX_UPLOAD_COUNT = 0;
          if (typeof WebGL2RenderingContext !== 'undefined') {
            const orig = WebGL2RenderingContext.prototype.texImage2D;
            WebGL2RenderingContext.prototype.texImage2D = function (...args) {
              window.__TEX_UPLOAD_COUNT++;
              return orig.apply(this, args);
            };
          }
        """)

        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => window.__SONORA_BOOT_READY__ !== undefined", timeout=25000)
        page.evaluate("() => window.__SONORA_BOOT_READY__")
        page.evaluate("() => document.getElementById('emptyCue')?.classList.add('dismissed')")
        page.wait_for_timeout(200)

        def wait_frames(n):
            page.evaluate("""(count) => new Promise((resolve) => {
              let left = count;
              const step = () => {
                if (--left <= 0) resolve();
                else requestAnimationFrame(step);
              };
              requestAnimationFrame(step);
            })""", n)

        def step_rendered_frames(n, dt=1/60):
            page.evaluate("""([count, stepDt]) => {
              const ce = window.sonora.cinemaEngine;
              const data = window.sonora.audio._telemetry || {};
              const t0 = performance.now();
              for (let i = 0; i < count; i++) {
                ce.render(data, t0 + i * stepDt * 1000, stepDt, { force: true });
              }
              return count;
            }""", [n, dt])

        def step_rig_only(n, dt=1/20):
            page.evaluate("""([count, stepDt]) => {
              const ce = window.sonora.cinemaEngine;
              const data = window.sonora.audio._telemetry || {};
              const t0 = performance.now();
              // Advance damping smoothly with cameraRig.apply then render 1 verification frame
              for (let i = 0; i < count - 1; i++) {
                ce.cameraRig.apply(ce.camera, stepDt);
              }
              ce.render(data, t0 + count * stepDt * 1000, stepDt, { force: true });
            }""", [n, dt])

        def get_cam_state():
            return page.evaluate("""() => {
              const c = window.sonora.cinemaEngine.camera;
              const r = window.sonora.cinemaEngine.cameraRig;
              const btn = document.getElementById('btnResetCameraView');
              return {
                pos: [c.position.x, c.position.y, c.position.z],
                quat: [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w],
                pan: [r.panOffset.x, r.panOffset.y, r.panOffset.z],
                target: [r._homeTarget.x + r.panOffset.x, r._homeTarget.y + r.panOffset.y, r._homeTarget.z + r.panOffset.z],
                zoomScale: r.zoomScale,
                baseDist: r._baseDist,
                isOffset: Boolean(r.isOffset),
                resetHidden: Boolean(!btn || btn.classList.contains('hidden')),
              };
            }""")

        def vec_dist(a, b):
            return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))

        # 1. 30 idle live frames on cin3d-sony-turntable and cin3d-cqt-harmonic-orrery
        for pid in ("cin3d-sony-turntable", "cin3d-cqt-harmonic-orrery"):
            page.evaluate("(id) => window.sonora.applyPreset(id, { immediate: true, silent: true })", pid)
            step_rendered_frames(2)
            c0 = get_cam_state()
            step_rendered_frames(30)
            c1 = get_cam_state()
            pos_d = vec_dist(c0["pos"], c1["pos"])
            quat_d = vec_dist(c0["quat"], c1["quat"])
            assert pos_d == 0.0, f"{pid}: expected posDelta===0 over 30 idle frames, got {pos_d}"
            assert quat_d == 0.0, f"{pid}: expected quatDelta===0 over 30 idle frames, got {quat_d}"
            assert c1["resetHidden"] is True, f"{pid}: #btnResetCameraView must stay hidden when idle"
        print("CHECK_1_IDLE=PASS", flush=True)

        # 9. Ambient suspension, heavy audio consumer gating, and backdrop-filter === none
        gate_check = page.evaluate("""async () => {
          const snap = await window.sonora.collectSystemDiagnostics();
          const ambEl = document.getElementById('sovAmbientCanvas');
          const topbarBf = getComputedStyle(document.getElementById('topbar')).backdropFilter;
          const metersBf = getComputedStyle(document.getElementById('metersBar')).backdropFilter;
          const consumers = window.sonora.audio.getHeavyMeterConsumers();
          return {
            ambientSuspended: snap.ambientSuspended,
            ambVisibility: ambEl ? ambEl.style.visibility : null,
            topbarBf,
            metersBf,
            consumers,
          };
        }""")
        assert gate_check["ambientSuspended"] is True, f"Expected ambientSuspended=true on cinema3d: {gate_check}"
        assert gate_check["ambVisibility"] == "hidden", f"Expected #sovAmbientCanvas hidden on cinema3d: {gate_check}"
        assert gate_check["topbarBf"] in ("none", ""), f"Expected #topbar backdrop-filter none, got {gate_check['topbarBf']}"
        assert gate_check["metersBf"] in ("none", ""), f"Expected #metersBar backdrop-filter none, got {gate_check['metersBf']}"
        assert gate_check["consumers"]["r128Active"] is False, f"Expected R128 gated off in studio view: {gate_check}"
        assert gate_check["consumers"]["transferCoherenceActive"] is False, f"Expected Dual-FFT gated off: {gate_check}"

        # Verify webgl2 also suspends ambientBackdrop
        page.evaluate("() => window.sonora.applyPreset('holo-voxel-ribbon', { immediate: true, silent: true })")
        wait_frames(2)
        wg_amb = page.evaluate("""async () => {
          const snap = await window.sonora.collectSystemDiagnostics();
          const ambEl = document.getElementById('sovAmbientCanvas');
          return { ambientSuspended: snap.ambientSuspended, ambVis: ambEl ? ambEl.style.visibility : null };
        }""")
        assert wg_amb["ambientSuspended"] is True and wg_amb["ambVis"] == "hidden", f"Expected webgl2 ambient suspended: {wg_amb}"
        print("CHECK_9_GATING=PASS", flush=True)

        # Switch back to cin3d-sony-turntable for camera rig + tonearm + texImage2D tests
        page.evaluate("() => window.sonora.applyPreset('cin3d-sony-turntable', { immediate: true, silent: true })")
        step_rendered_frames(2)

        # 8. Assert 0 texImage2D uploads over 20 steady-state live frames on cin3d-sony-turntable
        page.evaluate("() => { window.__TEX_UPLOAD_COUNT = 0; }")
        step_rendered_frames(20)
        tex_uploads = page.evaluate("() => window.__TEX_UPLOAD_COUNT")
        assert tex_uploads == 0, f"Expected 0 texImage2D uploads over 20 steady-state PS-X75 frames, got {tex_uploads}"
        print("CHECK_8_TEXIMAGE2D=PASS(0)", flush=True)

        # Helper for empty background coordinates inside #stageCinemaWrap
        stage_box = page.locator("#stageCinemaWrap").bounding_box()
        assert stage_box and stage_box["width"] > 200
        bg_x = stage_box["x"] + 45
        bg_y = stage_box["y"] + 55

        # 2. Left-Click drag on background orbits (posDelta > 0.2) and reveals #btnResetCameraView
        home = get_cam_state()
        page.mouse.move(bg_x, bg_y)
        page.mouse.down(button="left")
        page.mouse.move(bg_x + 120, bg_y - 45, steps=6)
        page.mouse.up(button="left")
        step_rig_only(12, 0.05)
        orbited = get_cam_state()
        orbit_delta = vec_dist(home["pos"], orbited["pos"])
        assert orbit_delta > 0.2, f"Expected orbit posDelta > 0.2, got {orbit_delta}"
        assert orbited["resetHidden"] is False, "Expected #btnResetCameraView visible after orbiting"
        print(f"CHECK_2_ORBIT=PASS({orbit_delta:.3f})", flush=True)

        # 5a. Press R to reset back to home pose & hide #btnResetCameraView
        page.keyboard.press("r")
        step_rig_only(10, 0.05)
        after_r = get_cam_state()
        assert vec_dist(home["pos"], after_r["pos"]) < 0.05, f"Expected R to reset camera pos, delta={vec_dist(home['pos'], after_r['pos'])}"
        assert after_r["resetHidden"] is True, "Expected #btnResetCameraView hidden after R reset"

        # 3a. Right-Click drag pans both camera.position and cameraRig.target
        page.mouse.move(bg_x, bg_y)
        page.mouse.down(button="right")
        page.mouse.move(bg_x + 100, bg_y + 40, steps=6)
        page.mouse.up(button="right")
        step_rig_only(12, 0.05)
        rpan = get_cam_state()
        assert vec_dist(home["pos"], rpan["pos"]) > 0.2, f"Right-click pan did not move camera.position"
        assert vec_dist(home["target"], rpan["target"]) > 0.2, f"Right-click pan did not move cameraRig.target"

        # 5b. Double-click empty background resets cleanly
        page.mouse.dblclick(bg_x, bg_y)
        step_rig_only(10, 0.05)
        after_dbl = get_cam_state()
        assert vec_dist(home["pos"], after_dbl["pos"]) < 0.05, f"Expected dblclick reset, delta={vec_dist(home['pos'], after_dbl['pos'])}"
        assert after_dbl["resetHidden"] is True, "Expected #btnResetCameraView hidden after dblclick reset"

        # 3b. Shift + Left-Click drag pans both camera.position and cameraRig.target
        page.keyboard.down("Shift")
        page.mouse.move(bg_x, bg_y)
        page.mouse.down(button="left")
        page.mouse.move(bg_x - 100, bg_y + 35, steps=6)
        page.mouse.up(button="left")
        page.keyboard.up("Shift")
        step_rig_only(12, 0.05)
        span = get_cam_state()
        assert vec_dist(home["pos"], span["pos"]) > 0.2, "Shift+Left pan did not move camera.position"
        assert vec_dist(home["target"], span["target"]) > 0.2, "Shift+Left pan did not move cameraRig.target"
        page.keyboard.press("r")
        step_rig_only(10, 0.05)
        print("CHECK_3_5_PAN_RESET=PASS", flush=True)

        # 4. Wheel scroll dollies smoothly within [0.35 * baseDist, 2.6 * baseDist]
        page.mouse.move(bg_x, bg_y)
        for _ in range(18):
            page.mouse.wheel(0, -300)
        step_rig_only(12, 0.05)
        z_in = get_cam_state()
        dist_in = vec_dist(z_in["pos"], z_in["target"])
        assert dist_in >= z_in["baseDist"] * 0.34, f"Zoom-in broke min clamp: dist={dist_in}, base={z_in['baseDist']}"
        assert z_in["zoomScale"] >= 0.35 - 1e-4 and z_in["zoomScale"] < 0.9, f"Expected zoomScale in [0.35, 0.9), got {z_in['zoomScale']}"

        for _ in range(36):
            page.mouse.wheel(0, 400)
        step_rig_only(12, 0.05)
        z_out = get_cam_state()
        dist_out = vec_dist(z_out["pos"], z_out["target"])
        assert dist_out <= z_out["baseDist"] * 2.61, f"Zoom-out broke max clamp: dist={dist_out}, base={z_out['baseDist']}"
        assert z_out["zoomScale"] <= 2.6 + 1e-4 and z_out["zoomScale"] > 1.2, f"Expected zoomScale in (1.2, 2.6], got {z_out['zoomScale']}"

        page.keyboard.press("r")
        step_rig_only(10, 0.05)
        print(f"CHECK_4_WHEEL=PASS({z_in['zoomScale']:.2f}..{z_out['zoomScale']:.2f})", flush=True)

        # 6. Drag directly on PS-X75 tonearm headshell hit proxy -> moves tonearm angle while camera stays stationary
        pre_arm = page.evaluate("""() => {
          const ce = window.sonora.cinemaEngine;
          const sc = ce.sceneController;
          const metrics = sc.getSceneMetrics();
          const c = ce.camera;
          const m = c.matrixWorldInverse.elements;
          const pr = c.projectionMatrix.elements;
          const wx = metrics.stylusWorld[0], wy = metrics.stylusWorld[1] + 0.08, wz = metrics.stylusWorld[2];
          const vx = m[0]*wx + m[4]*wy + m[8]*wz + m[12];
          const vy = m[1]*wx + m[5]*wy + m[9]*wz + m[13];
          const vz = m[2]*wx + m[6]*wy + m[10]*wz + m[14];
          const vw = m[3]*wx + m[7]*wy + m[11]*wz + m[15];
          const cx = pr[0]*vx + pr[4]*vy + pr[8]*vz + pr[12]*vw;
          const cy = pr[1]*vx + pr[5]*vy + pr[9]*vz + pr[13]*vw;
          const cw = pr[3]*vx + pr[7]*vy + pr[11]*vz + pr[15]*vw;
          const ndcX = cx / cw, ndcY = cy / cw;
          const rect = ce.renderer.domElement.getBoundingClientRect();
          return {
            screenX: rect.left + (ndcX * 0.5 + 0.5) * rect.width,
            screenY: rect.top + (-ndcY * 0.5 + 0.5) * rect.height,
            armAngle: metrics.tonearmAngle,
            trackProgress: metrics.trackProgress,
            yields: sc.shouldYieldPointerDown(ndcX, ndcY, c),
            pos: [c.position.x, c.position.y, c.position.z],
            quat: [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w],
          };
        }""")
        assert pre_arm["yields"] is True, f"Expected tonearm headshell point to yield camera orbit: {pre_arm}"
        page.mouse.move(pre_arm["screenX"], pre_arm["screenY"])
        page.mouse.down(button="left")
        page.mouse.move(pre_arm["screenX"] - 85, pre_arm["screenY"] + 12, steps=8)
        page.mouse.up(button="left")
        step_rendered_frames(2)
        post_arm = page.evaluate("""() => {
          const ce = window.sonora.cinemaEngine;
          const c = ce.camera;
          const metrics = ce.sceneController.getSceneMetrics();
          return {
            armAngle: metrics.tonearmAngle,
            trackProgress: metrics.trackProgress,
            pos: [c.position.x, c.position.y, c.position.z],
            quat: [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w],
          };
        }""")
        assert abs(post_arm["armAngle"] - pre_arm["armAngle"]) > 0.02, f"Expected tonearm angle change, pre={pre_arm['armAngle']} post={post_arm['armAngle']}"
        assert vec_dist(pre_arm["pos"], post_arm["pos"]) == 0.0, f"Camera moved during tonearm drag!"
        assert vec_dist(pre_arm["quat"], post_arm["quat"]) == 0.0, f"Camera rotated during tonearm drag!"
        print(f"CHECK_6_TONEARM=PASS({post_arm['armAngle'] - pre_arm['armAngle']:.4f})", flush=True)

        ctx.close()

        # ---- Context B: 5120x1440 DPR=2 smart native buffer, bloom, and reflection caps ----
        ctx5k = browser.new_context(viewport={"width": 5120, "height": 1440}, device_scale_factor=2)
        p5k = ctx5k.new_page()
        p5k.on("pageerror", lambda e: errors.append(f"pageerror5k: {e}"))
        p5k.goto(url, wait_until="domcontentloaded", timeout=30000)
        p5k.wait_for_function("() => window.__SONORA_BOOT_READY__ !== undefined", timeout=25000)
        p5k.evaluate("() => window.__SONORA_BOOT_READY__")
        p5k.evaluate("() => window.sonora.applyPreset('cin3d-sony-turntable', { immediate: true, silent: true })")
        res_sony = p5k.evaluate("""() => {
          const ce = window.sonora.cinemaEngine;
          ce.resize();
          const t = ce.getTelemetry();
          const brt = ce.bloomPass?.renderTargetsHorizontal?.[0];
          return {
            bufW: ce.renderer.domElement.width,
            bufH: ce.renderer.domElement.height,
            bloomW: brt ? brt.width : t.bloomWidth,
            bloomH: brt ? brt.height : t.bloomHeight,
            activeReflectionPasses: t.activeReflectionPasses,
          };
        }""")
        assert res_sony["bufW"] <= 5120, f"cinemaEngine buffer width exceeded 5120: {res_sony}"
        assert res_sony["bloomW"] <= 2560 and res_sony["bloomH"] <= 720, f"bloom RT exceeded 2560x720: {res_sony}"
        assert res_sony["activeReflectionPasses"] == 0, f"Expected 0 planar reflection passes on cin3d-sony-turntable: {res_sony}"

        p5k.evaluate("() => window.sonora.applyPreset('cin3d-cqt-harmonic-orrery', { immediate: true, silent: true })")
        res_orrery = p5k.evaluate("""() => {
          const ce = window.sonora.cinemaEngine;
          ce.resize();
          let reflW = 0, reflH = 0;
          ce.scene.traverse((obj) => {
            const tex = obj?.material?.uniforms?.tReflection?.value;
            if (tex && tex.image) {
              reflW = Math.max(reflW, tex.image.width || 0);
              reflH = Math.max(reflH, tex.image.height || 0);
            }
          });
          return {
            bufW: ce.renderer.domElement.width,
            reflW,
            reflH,
          };
        }""")
        assert res_orrery["bufW"] <= 5120, f"orrery buffer width exceeded 5120: {res_orrery}"
        assert res_orrery["reflW"] > 0 and res_orrery["reflW"] <= 1920 and res_orrery["reflH"] <= 720, f"orrery reflection RT out of bounds (expected 1..1920 x <=720): {res_orrery}"

        p5k.evaluate("() => window.sonora.applyPreset('holo-voxel-ribbon', { immediate: true, silent: true })")
        res_wg = p5k.evaluate("""() => {
          const wg = window.sonora.webglEngine;
          wg.resize();
          return { bufW: wg.canvas.width, bufH: wg.canvas.height };
        }""")
        assert res_wg["bufW"] <= 5120, f"webglEngine buffer width exceeded 5120: {res_wg}"
        print(f"CHECK_7_5K=PASS(sony={res_sony}, orrery={res_orrery}, webgl={res_wg})", flush=True)
        ctx5k.close()
        browser.close()

    assert not errors, "Console/page errors: " + "; ".join(errors)
    print(json.dumps({
        "idleCheck": "pass",
        "orbitDelta": round(orbit_delta, 3),
        "texUploadsOver20Frames": tex_uploads,
        "zoomInScale": round(z_in["zoomScale"], 3),
        "zoomOutScale": round(z_out["zoomScale"], 3),
        "armDeltaRad": round(post_arm["armAngle"] - pre_arm["armAngle"], 4),
        "sony5k": res_sony,
        "orrery5k": res_orrery,
        "webgl5k": res_wg,
    }))
finally:
    srv.terminate()
    try:
        srv.wait(timeout=5)
    except Exception:
        srv.kill()
`;

  execFileSync(pyBin, ['-c', pyScript], { stdio: 'inherit', timeout: 180000 });
});
