import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  AcousticReverbKernel,
  ACOUSTIC_REVERB_PRESETS,
} from '../app/renderer/acoustic-reverb-worklet.js';
import { MasteringDspKernel } from '../app/renderer/mastering-dsp-worklet.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SR = 48000;

function rmsRange(arr, start, end) {
  let sumSq = 0;
  const count = Math.max(1, end - start);
  for (let i = start; i < end; i++) {
    sumSq += arr[i] * arr[i];
  }
  return Math.sqrt(sumSq / count);
}

function stereoRmsDb(L, R, start, end) {
  let sumSq = 0;
  const count = Math.max(1, end - start);
  for (let i = start; i < end; i++) {
    sumSq += 0.5 * (L[i] * L[i] + R[i] * R[i]);
  }
  const r = Math.sqrt(sumSq / count);
  return r > 0 ? 20 * Math.log10(r) : -Infinity;
}

function coherentThdN(signal, start, len, freqHz, sampleRate) {
  let sumCos = 0;
  let sumSin = 0;
  let totalSq = 0;
  const w = (2 * Math.PI * freqHz) / sampleRate;
  for (let n = 0; n < len; n++) {
    const x = signal[start + n];
    const ang = w * n;
    sumCos += x * Math.cos(ang);
    sumSin += x * Math.sin(ang);
    totalSq += x * x;
  }
  const aCos = (2 * sumCos) / len;
  const aSin = (2 * sumSin) / len;
  const fundAmp = Math.hypot(aCos, aSin);
  let residSq = 0;
  for (let n = 0; n < len; n++) {
    const ang = w * n;
    const est = aCos * Math.cos(ang) + aSin * Math.sin(ang);
    const err = signal[start + n] - est;
    residSq += err * err;
  }
  const fundRms = fundAmp / Math.SQRT2;
  const residRms = Math.sqrt(residSq / len);
  const thdRatio = fundRms > 0 ? residRms / fundRms : Infinity;
  const thdPct = thdRatio * 100;
  const thdDb = thdRatio > 0 ? 20 * Math.log10(thdRatio) : -Infinity;
  return { fundAmp, fundRms, residRms, thdRatio, thdPct, thdDb };
}

function bandpassBiquad(input, freqHz, q, sampleRate) {
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cosW0 = Math.cos(w0);
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;
  const out = new Float64Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
    out[i] = y0;
  }
  return out;
}

function schroederT60(irL, irR, startIdx, sampleRate) {
  const n = irL.length;
  const edc = new Float64Array(n - startIdx);
  let acc = 0;
  for (let i = n - 1; i >= startIdx; i--) {
    acc += 0.5 * (irL[i] * irL[i] + irR[i] * irR[i]);
    edc[i - startIdx] = acc;
  }
  const e0 = edc[0];
  if (e0 <= 1e-18) return 0;

  let i5 = -1;
  let i25 = -1;
  const db5 = Math.pow(10, -5 / 10) * e0;
  const db25 = Math.pow(10, -25 / 10) * e0;
  for (let i = 0; i < edc.length; i++) {
    if (i5 < 0 && edc[i] <= db5) i5 = i;
    if (i25 < 0 && edc[i] <= db25) { i25 = i; break; }
  }
  if (i5 < 0 || i25 <= i5) return 0;
  // Least-squares linear regression of EDC dB curve over [-5 dB, -25 dB] (T20 * 3)
  let sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
  const count = i25 - i5 + 1;
  for (let i = i5; i <= i25; i++) {
    const t = i / sampleRate;
    const y = 10 * Math.log10(Math.max(1e-24, edc[i] / e0));
    sumX += t;
    sumY += y;
    sumXX += t * t;
    sumXY += t * y;
  }
  const denom = count * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-18) return 0;
  const slopeDbPerSec = (count * sumXY - sumX * sumY) / denom;
  return slopeDbPerSec < 0 ? -60 / slopeDbPerSec : 0;
}

function pearsonCorr(a, b, start, end) {
  let ma = 0, mb = 0;
  const n = end - start;
  for (let i = start; i < end; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = start; i < end; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

function countPeaks(arr, start, end, relThreshold = 1e-5) {
  let maxAbs = 0;
  for (let i = start; i < end; i++) {
    const a = Math.abs(arr[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const thr = Math.max(relThreshold, maxAbs * 0.03);
  let peaks = 0;
  for (let i = start + 1; i < end - 1; i++) {
    const a = Math.abs(arr[i]);
    if (a >= thr && a >= Math.abs(arr[i - 1]) && a > Math.abs(arr[i + 1])) {
      peaks++;
    }
  }
  return peaks;
}

function makeDeterministicRng(seed = 0x1234abcd) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generatePinkNoiseStereo(numFrames, targetRmsLinear) {
  const rng = makeDeterministicRng(20261227);
  const L = new Float64Array(numFrames);
  const R = new Float64Array(numFrames);
  const genChan = (out) => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let sumSq = 0;
    for (let i = 0; i < numFrames; i++) {
      const white = rng() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      out[i] = p;
      sumSq += p * p;
    }
    const scale = targetRmsLinear / Math.sqrt(sumSq / numFrames);
    for (let i = 0; i < numFrames; i++) out[i] *= scale;
  };
  genChan(L);
  genChan(R);
  return { L, R };
}

function generateC9ChordStereo(numFrames, sampleRate, targetRmsLinear) {
  // Musically strummed C9 chord with natural overtones across sub/mid/presence bands
  const freqs = [130.8128, 195.9977, 233.0819, 293.6648, 329.6276, 391.9954];
  const L = new Float64Array(numFrames);
  const R = new Float64Array(numFrames);
  let sumSq = 0;
  for (let i = 0; i < numFrames; i++) {
    const t = i / sampleRate;
    const lt = t % 0.75;
    const env = Math.min(1, lt / 0.01) * Math.exp(-lt * 2.2);
    let sL = 0, sR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const f = freqs[k] * (1 + 0.0005 * Math.sin(2 * Math.PI * 4.5 * t + k));
      const v = env * (
        Math.sin(2 * Math.PI * f * t)
        + 0.45 * Math.sin(4 * Math.PI * f * t)
        + 0.20 * Math.sin(6 * Math.PI * f * t)
        + 0.10 * Math.sin(10 * Math.PI * f * t)
      );
      const pan = 0.2 + 0.6 * (k / (freqs.length - 1));
      sL += v * Math.cos(pan * Math.PI * 0.5);
      sR += v * Math.sin(pan * Math.PI * 0.5);
    }
    L[i] = sL;
    R[i] = sR;
    sumSq += 0.5 * (sL * sL + sR * sR);
  }
  const scale = targetRmsLinear / Math.sqrt(sumSq / numFrames);
  for (let i = 0; i < numFrames; i++) {
    L[i] *= scale;
    R[i] *= scale;
  }
  return { L, R };
}

// ============================================================================
// Test 1 — Cold-Boot Dry Guarantee & Shift+B Panic Bypass (Headless Chromium)
// ============================================================================
test('Phase 12 Test 1: Cold-boot Source Direct (Dry) sanitizer and Shift+B Panic Bypass in Chromium', (t) => {
  let pyBin = null;
  for (const cand of ['python3', 'python']) {
    try {
      execFileSync(cand, ['-c', 'import playwright'], { stdio: 'ignore' });
      pyBin = cand;
      break;
    } catch {}
  }
  if (!pyBin) {
    t.skip('Python Playwright unavailable in this environment');
    return;
  }

  const pyScript = `
import json, os, socket, subprocess, time, urllib.request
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
                "--enable-webgl",
                "--enable-webgl2",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--disable-gpu-sandbox",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("console", lambda msg: errors.append(f"CONSOLE_{msg.type.upper()}: {msg.text}") if msg.type == "error" else None)

        # Pre-seed stale v9.0.0 localStorage with wet Hall, heavy EQ, and DBFB ON
        page.add_init_script("""
            localStorage.setItem('sonora.soundfield', '"hall"');
            localStorage.setItem('sonora.soundfieldMix', '0.46');
            localStorage.setItem('sonora.eqGains', '[6, 4, -3, 5, 6]');
            localStorage.setItem('sonora.dbfb', 'true');
            localStorage.removeItem('sonora.restoreDspOnLaunch');
        """)

        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => Boolean(window.__SONORA_BOOT_READY__ && window.sonora)", timeout=60000)
        page.evaluate("() => window.__SONORA_BOOT_READY__")
        page.wait_for_timeout(120)

        boot_state = page.evaluate("""() => ({
            soundfieldMode: window.sonora.audio.soundfieldMode,
            stateSoundfield: window.sonora.state.soundfield,
            hasActiveDsp: window.sonora.hasActiveDsp(),
            storedSoundfield: localStorage.getItem('sonora.soundfield'),
            restoreChk: document.getElementById('chkRestoreDspOnLaunch')?.checked ?? null,
            badgeText: document.getElementById('dspSafetyBadge')?.textContent?.trim() || '',
            badgeState: document.getElementById('dspSafetyBadge')?.dataset?.safetyState || '',
            overflow1280: document.documentElement.scrollWidth - window.innerWidth,
        })""")

        # Check responsive widths for topbar badge overflow
        page.set_viewport_size({"width": 5120, "height": 1440})
        page.wait_for_timeout(60)
        overflow_5120 = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(60)
        overflow_390 = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        page.set_viewport_size({"width": 1280, "height": 800})
        page.wait_for_timeout(60)

        # Engage Hall -> verify badge updates to DSP ACTIVE: HALL
        page.evaluate("() => window.sonora.setSoundfield('hall')")
        page.wait_for_timeout(80)
        hall_state = page.evaluate("""() => ({
            soundfieldMode: window.sonora.audio.soundfieldMode,
            hasActiveDsp: window.sonora.hasActiveDsp(),
            badgeText: document.getElementById('dspSafetyBadge')?.textContent?.trim() || '',
            badgeState: document.getElementById('dspSafetyBadge')?.dataset?.safetyState || '',
        })""")

        # Press Shift+B -> verify Panic Bypass resets everything to Source Direct (Dry)
        page.keyboard.press("Shift+B")
        page.wait_for_timeout(80)
        panic_state = page.evaluate("""() => ({
            soundfieldMode: window.sonora.audio.soundfieldMode,
            hasActiveDsp: window.sonora.hasActiveDsp(),
            badgeText: document.getElementById('dspSafetyBadge')?.textContent?.trim() || '',
            badgeState: document.getElementById('dspSafetyBadge')?.dataset?.safetyState || '',
            eqGains: [...window.sonora.state.eqGains],
            dbfb: window.sonora.state.dbfb,
            dsee: window.sonora.state.dsee,
        })""")

        browser.close()
    print(json.dumps({
        "boot": boot_state,
        "hall": hall_state,
        "panic": panic_state,
        "overflow": {"5120": overflow_5120, "1280": boot_state["overflow1280"], "390": overflow_390},
        "errors": errors,
    }))
    assert len(errors) == 0, f"Browser errors: {errors}"
finally:
    srv.terminate()
    try:
        srv.wait(timeout=5)
    except subprocess.TimeoutExpired:
        srv.kill()
`;

  const out = execFileSync(pyBin, ['-c', pyScript], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 });
  const res = JSON.parse(out.trim().split(/\r?\n/).pop());

  assert.equal(res.errors.length, 0);
  assert.equal(res.boot.soundfieldMode, 'bypass', 'Cold boot must force soundfieldMode === bypass');
  assert.equal(res.boot.hasActiveDsp, false, 'Cold boot must force hasActiveDsp === false');
  assert.equal(res.boot.restoreChk, false, '#chkRestoreDspOnLaunch must default unchecked');
  assert.equal(res.boot.storedSoundfield, '"bypass"', 'Stale persisted hall must be sanitized to bypass');
  assert.ok(res.boot.badgeText.includes('SOURCE DIRECT (DRY)'), `Expected SOURCE DIRECT (DRY), got ${res.boot.badgeText}`);
  assert.equal(res.boot.badgeState, 'source-direct');

  assert.ok(res.overflow['5120'] <= 2, `5120px overflow: ${res.overflow['5120']}`);
  assert.ok(res.overflow['1280'] <= 2, `1280px overflow: ${res.overflow['1280']}`);
  assert.ok(res.overflow['390'] <= 2, `390px overflow: ${res.overflow['390']}`);

  assert.equal(res.hall.soundfieldMode, 'hall');
  assert.equal(res.hall.hasActiveDsp, true);
  assert.ok(res.hall.badgeText.includes('DSP ACTIVE: HALL'), `Expected DSP ACTIVE: HALL, got ${res.hall.badgeText}`);
  assert.equal(res.hall.badgeState, 'dsp-active');

  assert.equal(res.panic.soundfieldMode, 'bypass');
  assert.equal(res.panic.hasActiveDsp, false);
  assert.ok(res.panic.badgeText.includes('SOURCE DIRECT (DRY)'), `Expected SOURCE DIRECT (DRY) after Shift+B, got ${res.panic.badgeText}`);
  assert.equal(res.panic.badgeState, 'source-direct');
  assert.deepEqual(res.panic.eqGains, [0, 0, 0, 0, 0]);
  assert.equal(res.panic.dbfb, false);
  assert.equal(res.panic.dsee, false);
});

// ============================================================================
// Test 2 — THD+N Distortion Proof (< 0.002% / -94 dB)
// ============================================================================
test('Phase 12 Test 2: MasteringDspKernel flat bit-transparency (< -100 dB) and linear DBFB (< 0.002% THD+N)', () => {
  const amp = Math.pow(10, -3 / 20); // -3 dBFS (0.707946)
  const totalFrames = SR * 4; // 3.0 s settle + 1.0 s coherent exact-cycle measurement
  const winStart = SR * 3;
  const winLen = SR; // Exact integer cycles for both 55 Hz and 1000 Hz

  const runCase = ({ freqHz, dbfbEnabled }) => {
    const k = new MasteringDspKernel(SR);
    k.setLimiterCeilingDb(-0.2);
    k.setDbfb(dbfbEnabled, 1.0);
    const inL = new Float32Array(totalFrames);
    const inR = new Float32Array(totalFrames);
    const outL = new Float32Array(totalFrames);
    const outR = new Float32Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) {
      const s = amp * Math.sin((2 * Math.PI * freqHz * i) / SR);
      inL[i] = s;
      inR[i] = s;
    }
    const blk = 128;
    for (let i = 0; i < totalFrames; i += blk) {
      const count = Math.min(blk, totalFrames - i);
      k.processBlock(inL.subarray(i, i + count), inR.subarray(i, i + count), outL.subarray(i, i + count), outR.subarray(i, i + count), count);
    }
    const res = coherentThdN(outL, winStart, winLen, freqHz, SR);
    const gainErrDb = 20 * Math.log10(res.fundAmp / amp);
    return { ...res, gainErrDb };
  };

  const flat1k = runCase({ freqHz: 1000, dbfbEnabled: false });
  const flat55 = runCase({ freqHz: 55, dbfbEnabled: false });
  const dbfb55 = runCase({ freqHz: 55, dbfbEnabled: true });
  const dbfb1k = runCase({ freqHz: 1000, dbfbEnabled: true });

  console.log('[phase12 THD+N]', {
    flat1k: { thdDb: flat1k.thdDb, thdPct: flat1k.thdPct, gainErrDb: flat1k.gainErrDb },
    flat55: { thdDb: flat55.thdDb, thdPct: flat55.thdPct, gainErrDb: flat55.gainErrDb },
    dbfb55: { thdDb: dbfb55.thdDb, thdPct: dbfb55.thdPct, gainErrDb: dbfb55.gainErrDb },
    dbfb1k: { thdDb: dbfb1k.thdDb, thdPct: dbfb1k.thdPct, gainErrDb: dbfb1k.gainErrDb },
  });

  assert.ok(flat1k.thdDb < -100 && flat1k.thdPct < 0.001, `Flat 1 kHz THD+N ${flat1k.thdDb.toFixed(2)} dB (${flat1k.thdPct.toFixed(5)}%)`);
  assert.ok(Math.abs(flat1k.gainErrDb) < 0.005, `Flat 1 kHz gainErr ${flat1k.gainErrDb.toFixed(6)} dB`);
  assert.ok(flat55.thdDb < -100 && flat55.thdPct < 0.001, `Flat 55 Hz THD+N ${flat55.thdDb.toFixed(2)} dB (${flat55.thdPct.toFixed(5)}%)`);
  assert.ok(Math.abs(flat55.gainErrDb) < 0.005, `Flat 55 Hz gainErr ${flat55.gainErrDb.toFixed(6)} dB`);

  assert.ok(dbfb55.thdDb < -94 && dbfb55.thdPct < 0.002, `DBFB 55 Hz THD+N ${dbfb55.thdDb.toFixed(2)} dB (${dbfb55.thdPct.toFixed(5)}%)`);
  assert.ok(dbfb1k.thdDb < -94 && dbfb1k.thdPct < 0.002, `DBFB 1 kHz THD+N ${dbfb1k.thdDb.toFixed(2)} dB (${dbfb1k.thdPct.toFixed(5)}%)`);
});

// ============================================================================
// Test 3 — Acoustic Echo Density, Modulated Decay & HF Air-Absorption
// ============================================================================
test('Phase 12 Test 3: AcousticReverbKernel pre-delay, ER decorrelation, echo density, Jot T60(f), sub-cut & LFO modulation', () => {
  const report = {};
  for (const [mode, targetT60] of [['hall', 1.85], ['church', 3.15]]) {
    const durSec = Math.max(4.5, targetT60 * 1.6);
    const n = Math.floor(SR * durSec);
    const inL = new Float64Array(n);
    const inR = new Float64Array(n);
    inL[0] = 1.0;
    inR[0] = 1.0;
    const outL = new Float64Array(n);
    const outR = new Float64Array(n);

    const k = new AcousticReverbKernel(SR, { mode, mix: 1.0 });
    k.processWetOnly(inL, inR, outL, outR, n);

    // 0..10 ms strictly silent (0.0)
    const tenMs = Math.floor(SR * 0.010);
    let maxEarly = 0;
    for (let i = 0; i < tenMs; i++) {
      maxEarly = Math.max(maxEarly, Math.abs(outL[i]), Math.abs(outR[i]));
    }
    assert.equal(maxEarly, 0.0, `${mode}: expected 0.0 wet output in 0..10 ms, got ${maxEarly}`);

    // 11..85 ms ER taps: non-zero energy and decorrelated stereo
    const s11 = Math.floor(SR * 0.011);
    const s85 = Math.floor(SR * 0.085);
    const erRms = Math.sqrt(0.5 * (rmsRange(outL, s11, s85) ** 2 + rmsRange(outR, s11, s85) ** 2));
    const erCorr = pearsonCorr(outL, outR, s11, s85);
    assert.ok(erRms > 1e-4, `${mode}: expected discrete ER energy in 11..85 ms, got ${erRms}`);
    assert.ok(erCorr < 0.65, `${mode}: expected ER Pearson corr < 0.65, got ${erCorr.toFixed(4)}`);

    // Late modal echo density > 2000 peaks/sec across L+R in 150..350 ms (0.20 s window)
    const s150 = Math.floor(SR * 0.150);
    const s350 = Math.floor(SR * 0.350);
    const peaksPerSec = (countPeaks(outL, s150, s350) + countPeaks(outR, s150, s350)) / 0.20;
    assert.ok(peaksPerSec > 2000, `${mode}: expected echo density > 2000/s, got ${peaksPerSec.toFixed(0)}/s`);

    // 1 kHz T60 from Dirac octave-bandpass Schroeder integration
    const bp1kL = bandpassBiquad(outL, 1000, Math.SQRT2, SR);
    const bp1kR = bandpassBiquad(outR, 1000, Math.SQRT2, SR);
    const preSamp = Math.floor((ACOUSTIC_REVERB_PRESETS[mode].preDelayMs / 1000) * SR);
    const t60Mid = schroederT60(bp1kL, bp1kR, preSamp, SR);
    assert.ok(
      t60Mid >= targetT60 * 0.80 && t60Mid <= targetT60 * 1.20,
      `${mode}: 1 kHz T60 ${t60Mid.toFixed(3)}s outside +/-20% of ${targetT60}s`,
    );

    // 6 kHz T60 via narrowband 250 ms 6 kHz sine burst (eliminates 2-4 kHz lower-skirt bleed)
    const burstFrames = Math.floor(SR * 0.250);
    const bLen = Math.floor(SR * (targetT60 + 1.5));
    const bInL = new Float64Array(bLen);
    const bInR = new Float64Array(bLen);
    const bOutL = new Float64Array(bLen);
    const bOutR = new Float64Array(bLen);
    for (let i = 0; i < burstFrames; i++) {
      const s = 0.5 * Math.sin((2 * Math.PI * 6000 * i) / SR);
      bInL[i] = s;
      bInR[i] = s;
    }
    const kb = new AcousticReverbKernel(SR, { mode, mix: 1.0 });
    kb.processWetOnly(bInL, bInR, bOutL, bOutR, bLen);
    const t60Hf = schroederT60(bOutL, bOutR, burstFrames + preSamp, SR);
    assert.ok(
      t60Hf > 0 && t60Hf <= t60Mid * 0.45,
      `${mode}: 6 kHz T60 ${t60Hf.toFixed(3)}s exceeds 0.45 * 1 kHz T60 (${(t60Mid * 0.45).toFixed(3)}s)`,
    );

    // Sub-bass < 90 Hz attenuation (>= 6.0 dB relative to 400 Hz)
    const measureSineWetDb = (freqHz) => {
      const len = SR * 2;
      const sInL = new Float64Array(len);
      const sInR = new Float64Array(len);
      const sOutL = new Float64Array(len);
      const sOutR = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        const s = 0.5 * Math.sin((2 * Math.PI * freqHz * i) / SR);
        sInL[i] = s; sInR[i] = s;
      }
      const ks = new AcousticReverbKernel(SR, { mode, mix: 1.0 });
      ks.processWetOnly(sInL, sInR, sOutL, sOutR, len);
      return stereoRmsDb(sOutL, sOutR, SR, len);
    };
    const db80 = measureSineWetDb(80);
    const db400 = measureSineWetDb(400);
    const subAttenDb = db400 - db80;
    assert.ok(subAttenDb >= 6.0, `${mode}: 80 Hz attenuation vs 400 Hz is ${subAttenDb.toFixed(2)} dB (< 6.0 dB)`);

    // Sustained 2.0 s 440 Hz sine (0.5 amp): non-stationary LFO modulation (wet-only) and peak <= 1.0 (default stereo mix)
    const len440 = SR * 2;
    const s440L = new Float64Array(len440);
    const s440R = new Float64Array(len440);
    const o440L = new Float64Array(len440);
    const o440R = new Float64Array(len440);
    const m440L = new Float64Array(len440);
    const m440R = new Float64Array(len440);
    for (let i = 0; i < len440; i++) {
      const s = 0.5 * Math.sin((2 * Math.PI * 440 * i) / SR);
      s440L[i] = s; s440R[i] = s;
    }
    const km = new AcousticReverbKernel(SR, { mode, mix: 1.0 });
    km.processWetOnly(s440L, s440R, o440L, o440R, len440);
    const kmMix = new AcousticReverbKernel(SR, { mode });
    kmMix.processStereo(s440L, s440R, m440L, m440R, len440);
    let wetPk440 = 0;
    let pk440 = 0;
    for (let i = 0; i < len440; i++) {
      wetPk440 = Math.max(wetPk440, Math.abs(o440L[i]), Math.abs(o440R[i]));
      pk440 = Math.max(pk440, Math.abs(m440L[i]), Math.abs(m440R[i]));
    }
    const winRms = [];
    for (let w = 0; w < 6; w++) {
      const a = Math.floor(SR * (0.8 + w * 0.2));
      const b = Math.floor(SR * (1.0 + w * 0.2));
      winRms.push(Math.sqrt(0.5 * (rmsRange(o440L, a, b) ** 2 + rmsRange(o440R, a, b) ** 2)));
    }
    const modSpread = Math.max(...winRms) - Math.min(...winRms);
    assert.ok(pk440 <= 1.0, `${mode}: default-mix sustained 440 Hz peak ${pk440.toFixed(4)} > 1.0`);
    assert.ok(Number.isFinite(wetPk440) && wetPk440 <= 1.25, `${mode}: wet-only sustained 440 Hz modal peak ${wetPk440.toFixed(4)} > 1.25`);
    assert.ok(Math.min(...winRms) > 0.01 && modSpread > 1e-4, `${mode}: expected non-stationary LFO modulation (min=${Math.min(...winRms).toFixed(4)}, spread=${modSpread.toFixed(6)})`);

    report[mode] = {
      erCorr: Number(erCorr.toFixed(3)),
      peaksPerSec: Math.round(peaksPerSec),
      t60Mid: Number(t60Mid.toFixed(3)),
      t60Hf: Number(t60Hf.toFixed(3)),
      hfRatio: Number((t60Hf / t60Mid).toFixed(3)),
      subAttenDb: Number(subAttenDb.toFixed(2)),
      pk440: Number(pk440.toFixed(3)),
      wetPk440: Number(wetPk440.toFixed(3)),
      modSpread: Number(modSpread.toFixed(5)),
    };
  }
  console.log('[phase12 acoustics]', report);
});

// ============================================================================
// Test 4 — Wet/Dry Loudness Parity (+/-0.4 dB)
// ============================================================================
test('Phase 12 Test 4: AcousticReverbKernel Wet/Dry loudness parity within +/-0.4 dB across all 6 rooms', () => {
  const numFrames = SR * 3;
  const start = Math.floor(SR * 0.5);
  const targetRms = Math.pow(10, -14 / 20); // -14 dBFS RMS proxy

  const pink = generatePinkNoiseStereo(numFrames, targetRms);
  const chord = generateC9ChordStereo(numFrames, SR, targetRms);

  const measureDelta = (sig, mode) => {
    const outL = new Float64Array(numFrames);
    const outR = new Float64Array(numFrames);
    const k = new AcousticReverbKernel(SR, { mode });
    k.processStereo(sig.L, sig.R, outL, outR, numFrames);
    return stereoRmsDb(outL, outR, start, numFrames);
  };

  const dryPinkDb = measureDelta(pink, 'bypass');
  const dryChordDb = measureDelta(chord, 'bypass');
  const rooms = ['hall', 'opera', 'church', 'jazz', 'stadium', 'studio'];
  const parity = {};

  for (const room of rooms) {
    const pinkDelta = measureDelta(pink, room) - dryPinkDb;
    const chordDelta = measureDelta(chord, room) - dryChordDb;
    parity[room] = {
      pinkDeltaDb: Number(pinkDelta.toFixed(3)),
      chordDeltaDb: Number(chordDelta.toFixed(3)),
    };
    assert.ok(Math.abs(pinkDelta) <= 0.4, `${room} pink loudness delta ${pinkDelta.toFixed(3)} dB exceeds +/-0.4 dB`);
    assert.ok(Math.abs(chordDelta) <= 0.4, `${room} C9 chord loudness delta ${chordDelta.toFixed(3)} dB exceeds +/-0.4 dB`);
  }
  console.log('[phase12 loudness parity]', parity);
});
