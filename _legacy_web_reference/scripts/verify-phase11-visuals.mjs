#!/usr/bin/env node
// Sonora Phase 11 — Headless Chromium Visual, Preset Studio, Hotkey Rebinding & 120-Cycle Soak Verification
// Uses python3 + playwright + SwiftShader WebGL2 against local server.mjs.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(os.tmpdir(), 'sonora-phase11-visuals');
fs.mkdirSync(OUT_DIR, { recursive: true });

function findPythonWithPlaywright() {
  for (const bin of ['python3', 'python']) {
    try {
      execFileSync(bin, ['-c', 'import playwright'], { stdio: 'ignore' });
      return bin;
    } catch {}
  }
  return null;
}

const pyBin = findPythonWithPlaywright();
if (!pyBin) {
  console.log('[verify-phase11-visuals] SKIPPED: python3 playwright not available.');
  process.exit(0);
}

const PORT = 4911 + Math.floor(Math.random() * 400);
const server = spawn('node', [path.join(ROOT, 'server.mjs')], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const cleanup = () => {
  try { server.kill('SIGTERM'); } catch {}
};
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(1); });

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('server.mjs start timeout')), 10000);
  const onData = (buf) => {
    if (String(buf).includes('http')) {
      clearTimeout(timer);
      resolve();
    }
  };
  server.stdout.on('data', onData);
  server.stderr.on('data', onData);
  server.on('exit', (code) => {
    clearTimeout(timer);
    reject(new Error(`server.mjs exited early with code ${code}`));
  });
});

const pyScript = `
import json, os, sys
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:${PORT}/?profile=ci-software"
OUT = ${JSON.stringify(OUT_DIR)}
errors = []
report = {}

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
    ctx = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "ERR_CONNECTION_REFUSED" not in m.text else None)

    page.goto(BASE_URL, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_function("() => window.__SONORA_BOOT_READY__ !== undefined", timeout=20000)
    page.evaluate("() => window.__SONORA_BOOT_READY__")
    page.wait_for_timeout(400)

    # 1. Verify catalog summary dynamically live in browser
    summary = page.evaluate("() => window.sonora.getCatalogSummary()")
    tier_sum = sum(t["count"] for t in summary["tiers"].values())
    assert summary["totalPresets"] >= 56, f"Expected >= 56 presets, got {summary['totalPresets']}"
    assert tier_sum == summary["totalPresets"], f"Tier sum {tier_sum} != totalPresets {summary['totalPresets']}"
    assert summary["tiers"]["cinema3d"]["count"] >= 23
    assert summary["tiers"]["hardware"]["count"] >= 24
    assert summary["tiers"]["archive"]["count"] == 0
    report["catalogSummary"] = summary["tiers"]

    # 2. Capture 4 new SDK flagships at 1280x720
    flagships = [
        "hw-sony-str-d1011s",
        "hw-sony-mhc-99es",
        "cin3d-cqt-harmonic-orrery",
        "cin3d-anisotropic-caustic-prism",
    ]
    for pid in flagships:
        page.evaluate("(id) => window.sonora.renderDeterministicFrame(id, { t: 2.5, energy: 0.88 })", pid)
        page.wait_for_timeout(180)
        page.screenshot(path=os.path.join(OUT, f"{pid}.png"))

    # 3. Verify public Preset Studio (Shift+A) opens without author flags, all 3 tabs work, compile shader
    page.evaluate("() => window.sonora.renderDeterministicFrame('hw-sony-str-d1011s', { t: 2.5, energy: 0.88 })")
    page.keyboard.press("Shift+A")
    page.wait_for_timeout(200)
    is_open = page.evaluate("() => window.sonora.getPresetStudio().isOpen()")
    assert is_open, "Shift+A failed to open public Preset Studio"
    page.screenshot(path=os.path.join(OUT, "preset-studio-customize.png"))

    # Switch to Shader Workshop tab & compile built-in template
    page.click('[role="tab"][data-tab="shader"], .ps-tab:nth-child(2)')
    page.wait_for_timeout(150)
    page.click('button:has-text("Compile")')
    page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, "preset-studio-shader.png"))

    # Switch to Share & Optics tab
    page.click('[role="tab"][data-tab="share"], .ps-tab:nth-child(3)')
    page.wait_for_timeout(150)
    page.screenshot(path=os.path.join(OUT, "preset-studio-share.png"))

    page.evaluate("() => window.sonora.closePresetStudio()")

    # 4. Hotkey Rebinding & Duplicate Conflict Protection
    page.evaluate("() => window.sonora.unfreeze()")
    page.wait_for_timeout(100)
    page.click("#btnHelp")
    page.wait_for_timeout(150)
    help_open = page.evaluate("() => document.getElementById('help').classList.contains('open')")
    assert help_open, "Help modal failed to open"
    first_badge = page.locator(".key-rebind-btn").first
    first_badge.click()
    page.wait_for_timeout(100)
    # Press 'v' which collides with Visuals Gallery
    page.keyboard.press("v")
    page.wait_for_timeout(100)
    conflict_text = page.locator("#shortcutConflictBanner").inner_text()
    assert "already bound" in conflict_text.lower(), f"Expected conflict banner, got: {conflict_text}"
    page.click("#btnResetShortcuts")
    page.click("#btnCloseHelp")

    # 5. Dynamic EQ & Room EQ runtime API verification
    page.evaluate("""() => {
      window.sonora.setDynamicEqEnabled(true, { silent: true });
      const res = window.sonora.applyRoomEqProfile('Room EQ V5.20\\\\nFilter 1: ON PK Fc 80 Hz Gain -5 dB Q 4.0', 'Desk');
      if (!res || !res.ok) throw new Error('Room EQ failed');
    }""")
    dyn_st = page.evaluate("() => window.sonora.getDynamicEqState()")
    room_st = page.evaluate("() => window.sonora.getRoomEqState()")
    assert dyn_st["enabled"] is True
    assert room_st["active"] is True
    page.evaluate("() => { window.sonora.clearRoomEqProfile(); window.sonora.setDynamicEqEnabled(false, { silent: true }); }")

    # 6. Multi-viewport zero horizontal overflow check (390 -> 5120)
    overflows = {}
    for w, h in [(390, 844), (1280, 720), (2560, 1440), (5120, 1440)]:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(150)
        ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        overflows[f"{w}x{h}"] = ov
        assert ov <= 2, f"Horizontal overflow at {w}x{h}: {ov}px"
    report["overflows"] = overflows

    # 7. Capture 5120x1440 Ultrawide CQT Harmonic Orrery
    page.evaluate("() => window.sonora.renderDeterministicFrame('cin3d-cqt-harmonic-orrery', { t: 3.0, energy: 0.88 })")
    page.wait_for_timeout(200)
    page.screenshot(path=os.path.join(OUT, "cin3d-cqt-harmonic-orrery-5120x1440.png"))

    # 8. 120-cycle preset switch soak check (Cinema 3D <-> Canvas <-> WebGL)
    page.set_viewport_size({"width": 640, "height": 360})
    soak_ids = [
        "cin3d-cqt-harmonic-orrery",
        "hw-sony-str-d1011s",
        "cin3d-anisotropic-caustic-prism",
        "hw-sony-mhc-99es",
        "holo-voxel-ribbon",
        "cin3d-kinetic-curl-accelerator",
    ]
    # Warm up first on baseline preset
    for pid in soak_ids:
        page.evaluate("(id) => window.sonora.applyPreset(id, { immediate: true, silent: true })", pid)
    page.evaluate("() => window.sonora.applyPreset('cin3d-cqt-harmonic-orrery', { immediate: true, silent: true })")
    base_mem = page.evaluate("() => window.sonora.getMemoryTelemetry()")
    for i in range(120):
        pid = soak_ids[i % len(soak_ids)]
        page.evaluate("(id) => window.sonora.applyPreset(id, { immediate: true, silent: true })", pid)
    # Return to cin3d-cqt-harmonic-orrery before sampling end_mem to compare like-for-like
    page.evaluate("() => window.sonora.applyPreset('cin3d-cqt-harmonic-orrery', { immediate: true, silent: true })")
    end_mem = page.evaluate("() => window.sonora.getMemoryTelemetry()")
    delta_geo = end_mem["cinemaInfo"]["geometries"] - base_mem["cinemaInfo"]["geometries"]
    delta_tex = end_mem["cinemaInfo"]["textures"] - base_mem["cinemaInfo"]["textures"]
    report["soak"] = {
        "cycles": 120,
        "base": base_mem["cinemaInfo"],
        "end": end_mem["cinemaInfo"],
        "deltaGeometries": delta_geo,
        "deltaTextures": delta_tex,
        "cinemaContextLossCount": end_mem["cinemaContextLossCount"],
        "webglContextLossCount": end_mem["webglContextLossCount"],
    }
    assert end_mem["cinemaContextLossCount"] == 0, "Cinema WebGL2 context lost during soak"
    assert end_mem["webglContextLossCount"] == 0, "WebGL1 context lost during soak"
    assert delta_geo == 0, f"Geometry leak suspected: delta={delta_geo}"
    assert delta_tex == 0, f"Texture leak suspected: delta={delta_tex}"

    browser.close()

report["errors"] = errors
print(json.dumps(report, indent=2))
if errors:
    sys.stderr.write("Console/Page errors detected:\\n" + "\\n".join(errors) + "\\n")
    sys.exit(1)
`;

try {
  execFileSync(pyBin, ['-c', pyScript], { stdio: 'inherit', timeout: 120000 });
  console.log(`\n[verify-phase11-visuals] PASSED — screenshots saved to ${OUT_DIR}\n`);
} finally {
  cleanup();
}
