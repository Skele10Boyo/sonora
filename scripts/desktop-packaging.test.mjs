import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(import.meta.dirname, '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist']);
const WIN_SCRIPT_EXTS = new Set(['.bat', '.cmd', '.ps1']);

function collectFilesByExt(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectFilesByExt(full, exts, out);
    } else if (entry.isFile() && exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function rel(filePath) {
  return path.relative(rootDir, filePath).replace(/\\/g, '/');
}

function stripQuotedAndEscapedCmd(line) {
  return line
    .replace(/"[^"]*"/g, '""')
    .replace(/\^./g, '');
}

test('repo-wide .bat/.cmd/.ps1 hygiene forbids .bat files, enforces strict .cmd CRLF safety, and bans browser launches', () => {
  const scripts = collectFilesByExt(rootDir, WIN_SCRIPT_EXTS);
  const batFiles = scripts.filter((p) => path.extname(p).toLowerCase() === '.bat').map(rel).sort();
  const cmdFiles = scripts.filter((p) => path.extname(p).toLowerCase() === '.cmd').map(rel).sort();
  const ps1Files = scripts.filter((p) => path.extname(p).toLowerCase() === '.ps1').map(rel).sort();

  assert.deepEqual(batFiles, [], `Legacy .bat files must be purged from repo: ${batFiles.join(', ')}`);
  assert.deepEqual(
    cmdFiles,
    ['Build-Sonora-Installer.cmd', 'Install-Audio-Driver.cmd'],
    `Repository .cmd launchers must strictly match Phase 6 set, found: ${cmdFiles.join(', ')}`
  );
  assert.ok(ps1Files.length >= 2, `Expected at least 2 .ps1 scripts, found ${ps1Files.length}`);

  const bannedLaunchPatterns = [
    /\bstart\s+(?:""\s+)?https?:/i,
    /\bchrome(?:\.exe)?\b/i,
    /\bmsedge(?:\.exe)?\b/i,
    /\bfirefox(?:\.exe)?\b/i,
    /\bstart\s+.*\.html\b/i,
    /localhost:\d+/i,
  ];

  for (const fullPath of [...cmdFiles, ...ps1Files].map((r) => path.join(rootDir, r))) {
    const name = rel(fullPath);
    const buf = fs.readFileSync(fullPath);
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.equal(hasBom, false, `${name} must not contain a UTF-8 BOM`);

    const raw = buf.toString('utf8');
    const crlfCount = (raw.match(/\r\n/g) || []).length;
    const bareLf = (raw.match(/(?<!\r)\n/g) || []).length;
    const bareCr = (raw.match(/\r(?!\n)/g) || []).length;
    assert.ok(crlfCount > 0, `${name} must contain CRLF line endings`);
    assert.equal(bareLf, 0, `${name} contains ${bareLf} bare LF line endings`);
    assert.equal(bareCr, 0, `${name} contains ${bareCr} bare CR line endings`);
  }

  for (const name of cmdFiles) {
    const content = fs.readFileSync(path.join(rootDir, name), 'utf8');
    assert.match(content, /^\s*setlocal\s+disabledelayedexpansion\b/im, `${name} must use setlocal disabledelayedexpansion`);
    assert.doesNotMatch(content, /^\s*setlocal\s+enabledelayedexpansion\b/im, `${name} must not enable delayed expansion`);

    for (const re of bannedLaunchPatterns) {
      assert.doesNotMatch(content, re, `${name} contains banned browser/HTML/localhost launch pattern: ${re}`);
    }

    const lines = content.split('\r\n');
    let parenDepth = 0;
    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const trimmed = lines[i].trim();
      if (!trimmed || /^rem(\s|$)/i.test(trimmed) || /^::/.test(trimmed)) continue;

      const echoMatch = /^@?echo(?:\.|\s+)(.*)$/i.exec(trimmed);
      if (echoMatch && !/^(off|on)$/i.test(echoMatch[1].trim())) {
        const sanitizedEcho = stripQuotedAndEscapedCmd(echoMatch[1]);
        assert.doesNotMatch(
          sanitizedEcho,
          /[&|<>()]/,
          `${name}:${lineNo} has unescaped &, |, <, >, (, or ) on echo line: ${lines[i]}`
        );
        continue;
      }

      const sanitized = stripQuotedAndEscapedCmd(trimmed);
      const isCloseElseOpen = /^\)\s*else\b.*\($/i.test(sanitized);
      const isBlockClose = sanitized === ')';
      const isIfOrElseOpen = /^(?:if|else)\b.*\($/i.test(sanitized);

      if (parenDepth > 0 && !isCloseElseOpen && !isBlockClose) {
        if (isIfOrElseOpen) {
          const opens = (sanitized.match(/\(/g) || []).length;
          const closes = (sanitized.match(/\)/g) || []).length;
          assert.equal(opens - closes, 1, `${name}:${lineNo} unbalanced parens inside block: ${lines[i]}`);
          parenDepth += 1;
        } else {
          assert.doesNotMatch(
            sanitized,
            /[&|<>()]/,
            `${name}:${lineNo} has unescaped metacharacter inside block: ${lines[i]}`
          );
        }
        continue;
      }

      if (isCloseElseOpen) {
        assert.ok(parenDepth > 0, `${name}:${lineNo} unmatched ') else ('`);
      } else if (isBlockClose) {
        parenDepth = Math.max(0, parenDepth - 1);
      } else if (isIfOrElseOpen) {
        parenDepth += 1;
      }
    }
    assert.equal(parenDepth, 0, `${name} has unclosed parenthesis block(s)`);
  }
});

test('build/icon.ico is a valid 7-resolution Windows 11 icon (256 PNG RGBA + 16..128 32-bit DIBs)', () => {
  const icoPath = path.join(rootDir, 'build', 'icon.ico');
  assert.ok(fs.existsSync(icoPath), 'build/icon.ico must exist');
  const buf = fs.readFileSync(icoPath);
  assert.ok(buf.length >= 6 + 7 * 16, 'build/icon.ico is too small for ICONDIR + 7 entries');

  assert.equal(buf.readUInt16LE(0), 0, 'ICONDIR reserved must be 0');
  assert.equal(buf.readUInt16LE(2), 1, 'ICONDIR type must be 1 (icon)');
  assert.equal(buf.readUInt16LE(4), 7, 'ICONDIR count must be 7');

  const entries = [];
  for (let i = 0; i < 7; i++) {
    const off = 6 + i * 16;
    const width = buf[off] === 0 ? 256 : buf[off];
    const height = buf[off + 1] === 0 ? 256 : buf[off + 1];
    const bitCount = buf.readUInt16LE(off + 6);
    const bytesInRes = buf.readUInt32LE(off + 8);
    const imageOffset = buf.readUInt32LE(off + 12);

    assert.equal(width, height, `ICONDIRENTRY[${i}] must be square (${width}x${height})`);
    assert.equal(bitCount, 32, `ICONDIRENTRY[${i}] (${width}px) must be 32-bit`);
    assert.ok(bytesInRes > 0, `ICONDIRENTRY[${i}] (${width}px) bytesInRes must be > 0`);
    assert.ok(imageOffset >= 6 + 7 * 16, `ICONDIRENTRY[${i}] imageOffset overlaps header`);
    assert.ok(imageOffset + bytesInRes <= buf.length, `ICONDIRENTRY[${i}] payload exceeds file bounds`);

    entries.push({ size: width, bytesInRes, imageOffset });
  }

  const sortedSizes = entries.map((e) => e.size).sort((a, b) => a - b);
  assert.deepEqual(sortedSizes, [16, 24, 32, 48, 64, 128, 256]);

  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const entry of entries) {
    const payload = buf.subarray(entry.imageOffset, entry.imageOffset + entry.bytesInRes);
    if (entry.size === 256) {
      assert.ok(payload.length >= 33, '256x256 PNG payload truncated');
      assert.ok(payload.subarray(0, 8).equals(pngMagic), '256x256 payload must start with PNG magic');
      assert.equal(payload.readUInt32BE(8), 13, 'IHDR chunk length must be 13');
      assert.equal(payload.subarray(12, 16).toString('ascii'), 'IHDR', 'First PNG chunk must be IHDR');
      assert.equal(payload.readUInt32BE(16), 256, 'IHDR width must be 256');
      assert.equal(payload.readUInt32BE(20), 256, 'IHDR height must be 256');
      assert.equal(payload[24], 8, 'IHDR bit depth must be 8');
      assert.equal(payload[25], 6, 'IHDR color type must be 6 (RGBA)');
    } else {
      assert.ok(payload.length >= 40, `${entry.size}px DIB payload shorter than BITMAPINFOHEADER`);
      assert.equal(payload.readUInt32LE(0), 40, `${entry.size}px biSize must be 40`);
      assert.equal(payload.readInt32LE(4), entry.size, `${entry.size}px biWidth mismatch`);
      assert.equal(payload.readInt32LE(8), entry.size * 2, `${entry.size}px biHeight must be size * 2`);
      assert.equal(payload.readUInt16LE(14), 32, `${entry.size}px biBitCount must be 32`);

      const pixelBytes = entry.size * entry.size * 4;
      assert.ok(40 + pixelBytes <= payload.length, `${entry.size}px DIB pixel data truncated`);
      let nonZeroRgb = false;
      let nonZeroAlpha = false;
      for (let p = 40; p < 40 + pixelBytes; p += 4) {
        if (payload[p] || payload[p + 1] || payload[p + 2]) nonZeroRgb = true;
        if (payload[p + 3]) nonZeroAlpha = true;
        if (nonZeroRgb && nonZeroAlpha) break;
      }
      assert.ok(nonZeroRgb, `${entry.size}px DIB must contain non-zero RGB pixels`);
      assert.ok(nonZeroAlpha, `${entry.size}px DIB must contain non-zero alpha pixels`);
    }
  }
});

test('Electron main.cjs & preload.cjs enforce GPU switches, security flags, permissions, tray DSP sync, and --restore-audio', () => {
  const mainCjs = fs.readFileSync(path.join(rootDir, 'app', 'desktop', 'main.cjs'), 'utf8');
  const preloadCjs = fs.readFileSync(path.join(rootDir, 'app', 'desktop', 'preload.cjs'), 'utf8');

  const requiredSwitches = [
    'force_high_performance_gpu',
    'ignore-gpu-blocklist',
    'enable-gpu-rasterization',
    'enable-zero-copy',
    'disable-renderer-backgrounding',
    'disable-background-timer-throttling',
    'autoplay-policy',
    'no-user-gesture-required',
  ];
  for (const sw of requiredSwitches) {
    assert.ok(mainCjs.includes(sw), `main.cjs must configure Chromium switch/value '${sw}'`);
  }

  assert.match(mainCjs, /setAppUserModelId\(['"]com\.sonora\.audiostudio['"]\)/);
  assert.match(mainCjs, /requestSingleInstanceLock\s*\(/);
  assert.match(mainCjs, /titleBarStyle\s*:[\s\S]{0,80}?['"]hidden['"]/);
  assert.match(mainCjs, /titleBarOverlay\s*:/);
  assert.match(mainCjs, /contextIsolation\s*:\s*true/);
  assert.match(mainCjs, /nodeIntegration\s*:\s*false/);
  assert.match(mainCjs, /backgroundThrottling\s*:\s*false/);

  for (const perm of ['media', 'audioCapture', 'speaker-selection']) {
    assert.ok(mainCjs.includes(`'${perm}'`) || mainCjs.includes(`"${perm}"`), `main.cjs must allow '${perm}' permission`);
  }

  const restoreArgIdx = mainCjs.indexOf('--restore-audio');
  const singleLockIdx = mainCjs.indexOf('requestSingleInstanceLock');
  assert.ok(restoreArgIdx !== -1 && restoreArgIdx < singleLockIdx, '--restore-audio early exit must run before requestSingleInstanceLock');
  assert.match(mainCjs, /restoreWinAudioSync\s*\(\s*\{\s*force\s*:\s*true\s*\}\s*\)/);
  assert.match(mainCjs, /app\.exit\(\s*0\s*\)/);

  assert.match(mainCjs, /Soundfield Mode/);
  assert.match(mainCjs, /type\s*:\s*['"]radio['"]/);
  assert.match(mainCjs, /A\/B Dry/);
  assert.match(mainCjs, /['"]sonora:visibility-state['"]/);

  assert.match(preloadCjs, /exposeInMainWorld\s*\(\s*['"]sonoraDesktop['"]/);
  assert.match(preloadCjs, /exposeInMainWorld\s*\(\s*['"]desktop['"]/);
});

test('windows-audio-endpoints.cjs handles sentinels, mocked win32 bridge lifecycle, injection guard, and bounds clamping', async (t) => {
  const endpoints = require(path.join(rootDir, 'app', 'desktop', 'windows-audio-endpoints.cjs'));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-desktop-ep-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const sentinelPath = endpoints.getSentinelFilePath(tmpDir);
  assert.equal(sentinelPath, path.join(tmpDir, 'Sonora', 'audio-endpoint-sentinel.json'));
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), false);

  endpoints.writeEndpointSentinel(tmpDir, { active: false, previousDefaultId: '{0.0.0.00000000}.{abc}' });
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), false);
  assert.equal(endpoints.readEndpointSentinel(tmpDir).active, false);

  endpoints.writeEndpointSentinel(tmpDir, { active: true, previousDefaultId: '{0.0.0.00000000}.{def}' });
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), true);

  endpoints.clearEndpointSentinel(tmpDir);
  assert.equal(endpoints.readEndpointSentinel(tmpDir), null);
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), false);

  // Corrupt JSON must fail-safe to true so startup recovery runs
  fs.mkdirSync(path.dirname(sentinelPath), { recursive: true });
  fs.writeFileSync(sentinelPath, '{corrupt json', 'utf8');
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), true);
  endpoints.clearEndpointSentinel(tmpDir);

  // Legacy dsp-bridge-state.json must also trigger recovery
  const legacyPath = path.join(tmpDir, 'Sonora', 'dsp-bridge-state.json');
  fs.writeFileSync(legacyPath, JSON.stringify({ active: true, previousDefaultId: '{legacy-id}' }), 'utf8');
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), true);
  endpoints.clearEndpointSentinel(tmpDir);
  assert.equal(fs.existsSync(legacyPath), false);

  // Mocked win32 bridge lifecycle
  const asyncCalls = [];
  const syncCalls = [];
  let startResponse = { ok: false, bridgeActive: false };

  const execFileFn = (_cmd, args, _opts, cb) => {
    const callback = typeof _opts === 'function' ? _opts : cb;
    asyncCalls.push(args);
    callback(null, JSON.stringify(startResponse), '');
  };
  const execFileSyncFn = (_cmd, args) => {
    syncCalls.push(args);
    return JSON.stringify({ ok: true, bridgeActive: false });
  };

  const mgr = endpoints.createWindowsAudioEndpointManager({
    appDataDir: tmpDir,
    routerScriptPath: 'C:\\Sonora\\win-audio-router.ps1',
    driverScriptPath: 'C:\\Sonora\\install-virtual-driver.ps1',
    platform: 'win32',
    execFileFn,
    execFileSyncFn,
  });

  // Failed start must NOT persist sentinel
  await mgr.startBridge();
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), false);

  // Successful active start MUST persist sentinel
  startResponse = {
    ok: true,
    bridgeActive: true,
    previousDefaultId: '{0.0.0.00000000}.{phys-1}',
    previousDefaultName: 'Speakers (Realtek)',
  };
  await mgr.startBridge();
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), true);
  assert.equal(endpoints.readEndpointSentinel(tmpDir).previousDefaultId, '{0.0.0.00000000}.{phys-1}');

  // stopBridge restores previousDefaultId and clears sentinel
  startResponse = { ok: true, bridgeActive: false };
  await mgr.stopBridge();
  const stopArgs = asyncCalls[asyncCalls.length - 1];
  assert.ok(stopArgs.includes('stop'), 'stopBridge must invoke -Action stop');
  assert.ok(stopArgs.includes('-TargetId'), 'stopBridge must pass safe -TargetId from sentinel');
  assert.ok(stopArgs.includes('{0.0.0.00000000}.{phys-1}'));
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), false);

  // Malicious endpoint ID must be rejected and NOT passed as -TargetId
  await mgr.stopBridge('Speakers; rm -rf /');
  const injectedArgs = asyncCalls[asyncCalls.length - 1];
  assert.equal(injectedArgs.includes('-TargetId'), false, 'Malicious endpoint ID must not be passed as -TargetId');
  assert.equal(injectedArgs.some((a) => String(a).includes('; rm')), false);

  // recoverOnStartup invokes -Action recover when stale sentinel exists
  endpoints.writeEndpointSentinel(tmpDir, { active: true, previousDefaultId: '{0.0.0.00000000}.{stale-1}' });
  const beforeRecover = asyncCalls.length;
  await mgr.recoverOnStartup();
  const recoverCalls = asyncCalls.slice(beforeRecover);
  assert.ok(recoverCalls.some((a) => a.includes('recover')), 'recoverOnStartup must invoke -Action recover');
  assert.equal(endpoints.hasActiveEndpointSentinel(tmpDir), false);

  // restoreWinAudioSync({ force: true }) executes synchronously even without sentinel
  const syncBefore = syncCalls.length;
  mgr.restoreWinAudioSync({ force: true });
  assert.equal(syncCalls.length, syncBefore + 1, 'restoreWinAudioSync({ force: true }) must invoke execFileSyncFn');

  // validateWindowBounds: dual-monitor valid bounds preserved; unplugged monitor clamped & centered
  const dualDisplays = [
    { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } },
  ];
  const validDual = { x: 2050, y: 80, width: 1440, height: 860, maximized: false };
  const kept = endpoints.validateWindowBounds(validDual, dualDisplays);
  assert.equal(kept.x, 2050);
  assert.equal(kept.y, 80);
  assert.equal(kept.width, 1440);
  assert.equal(kept.height, 860);

  const singleDisplay = [{ workArea: { x: 0, y: 0, width: 1280, height: 720 } }];
  const unplugged = endpoints.validateWindowBounds({ x: 2600, y: 120, width: 1440, height: 860, maximized: true }, singleDisplay);
  assert.ok(unplugged.width <= 1280 && unplugged.width >= 640);
  assert.ok(unplugged.height <= 720 && unplugged.height >= 420);
  assert.ok(unplugged.x >= 0 && unplugged.x + unplugged.width <= 1280);
  assert.ok(unplugged.y >= 0 && unplugged.y + unplugged.height <= 720);
  assert.equal(unplugged.maximized, true);
});

test('electron-builder.yml, build/installer.nsh, .gitignore, and Windows CI workflow match Phase 6 packaging contract', () => {
  const builderYml = fs.readFileSync(path.join(rootDir, 'electron-builder.yml'), 'utf8');
  const nsh = fs.readFileSync(path.join(rootDir, 'build', 'installer.nsh'), 'utf8');
  const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
  const workflow = fs.readFileSync(path.join(rootDir, '.github', 'workflows', 'windows-desktop.yml'), 'utf8');

  assert.match(builderYml, /\bnsis\b/);
  assert.ok(builderYml.includes('Sonora-Setup-${version}-x64.${ext}'));
  assert.match(builderYml, /\bportable\b/);
  assert.ok(builderYml.includes('Sonora-Portable-${version}-x64.${ext}'));
  assert.match(builderYml, /\basarUnpack\b/);
  assert.ok(builderYml.includes('audio-router/**/*'));
  assert.equal(/sonora-archive-/.test(builderYml), false, 'electron-builder.yml must not reference deleted sonora-archive-* chunks');

  assert.match(nsh, /!macro\s+customUnInstall\b/);
  assert.match(nsh, /--restore-audio/);

  assert.match(gitignore, /^dist\/$/m, '.gitignore must ignore dist/');

  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /electron-builder\s+--win\s+nsis\s+portable\s+--x64/);
  assert.ok(workflow.includes('Sonora-Setup-*-x64.exe'));
  assert.ok(workflow.includes('Sonora-Portable-*-x64.exe'));
  assert.ok(workflow.includes('latest.yml'));
  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /softprops\/action-gh-release@v2/);
});

test('Phase 12 fast Windows packaging metadata, electron-builder.yml whitelist, and Build-Sonora-Installer.cmd contract', () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const appPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'app', 'package.json'), 'utf8'));
  const builderYml = fs.readFileSync(path.join(rootDir, 'electron-builder.yml'), 'utf8');
  const buildCmdBuf = fs.readFileSync(path.join(rootDir, 'Build-Sonora-Installer.cmd'));
  const buildCmd = buildCmdBuf.toString('utf8');

  // Version & metadata parity
  assert.equal(rootPkg.version, '9.2.0', 'root package.json version must be 9.2.0');
  assert.equal(appPkg.version, '9.2.0', 'app/package.json version must be 9.2.0');
  assert.ok(typeof rootPkg.description === 'string' && rootPkg.description.trim().length > 0, 'root package.json must have non-empty description');
  assert.ok(typeof appPkg.description === 'string' && appPkg.description.trim().length > 0, 'app/package.json must have non-empty description');
  assert.ok(typeof rootPkg.author === 'string' && rootPkg.author.trim().length > 0, 'root package.json must have non-empty author');
  assert.ok(typeof appPkg.author === 'string' && appPkg.author.trim().length > 0, 'app/package.json must have non-empty author');
  assert.equal(rootPkg.description, appPkg.description);
  assert.equal(rootPkg.author, appPkg.author);

  // Single-pass Windows npm scripts
  assert.equal(
    rootPkg.scripts['dist:win'],
    'node scripts/generate-desktop-assets.mjs && npm run build && electron-builder --win nsis --x64 --publish never'
  );
  assert.equal(
    rootPkg.scripts['dist:win:portable'],
    'node scripts/generate-desktop-assets.mjs && npm run build && electron-builder --win portable --x64 --publish never'
  );
  assert.equal(
    rootPkg.scripts['dist:win:fast'],
    'node scripts/generate-desktop-assets.mjs && npm run build && electron-builder --win dir --x64 --publish never'
  );

  // electron-builder.yml speed & size settings
  assert.match(builderYml, /^compression:\s*normal\s*$/m, 'electron-builder.yml must set compression: normal');
  assert.match(
    builderYml,
    /^electronLanguages:\s*(?:\[[^\]]*["']en-US["'][^\]]*\]|\r?\n\s+-\s*["']?en-US["']?)/m,
    'electron-builder.yml must include electronLanguages containing en-US'
  );
  assert.equal(/^\s+app:\s*\.\s*$/m.test(builderYml), false, 'electron-builder.yml must not specify superfluous directories.app: .');
  assert.match(builderYml, /^directories:\r?\n(?:  [^\r\n]+\r?\n)*  output:\s*dist\s*$/m);
  assert.match(builderYml, /^directories:\r?\n(?:  [^\r\n]+\r?\n)*  buildResources:\s*build\s*$/m);

  // Strict runtime files whitelist and exclusions (appDir auto-resolved to app/)
  assert.match(builderYml, /^npmRebuild:\s*false\s*$/m, 'electron-builder.yml must set npmRebuild: false');
  const requiredTopEntries = [
    '- package.json',
    '- desktop/**/*',
    '- renderer/**/*',
    '- audio-router/**/*',
    '- assets/**/*',
    '- "!**/*.map"',
    '- "!**/*.d.ts"',
    '- "!**/docs/**"',
    '- "!**/scripts/**"',
    '- "!**/node_modules/**"',
    '- "!package-lock.json"',
    '- "!sonora-standalone.html"',
  ];
  for (const entry of requiredTopEntries) {
    assert.ok(builderYml.includes(entry), `electron-builder.yml files whitelist must include '${entry}'`);
  }

  assert.match(
    builderYml,
    /-\s+from:\s+\.\.\/build\r?\n\s+to:\s+assets\r?\n\s+filter:\r?\n\s+-\s+icon\.ico/,
    'electron-builder.yml must copy ../build/icon.ico to assets'
  );
  const nmBlockMatch = /-\s+from:\s+\.\.\/node_modules\r?\n\s+to:\s+node_modules\r?\n\s+filter:\r?\n((?:\s+-[^\r\n]*(?:\r?\n|$))+)/.exec(builderYml);
  assert.ok(nmBlockMatch, 'electron-builder.yml must define explicit ../node_modules FileSet');
  const nmEntries = nmBlockMatch[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('-'))
    .map((line) => line.slice(1).trim().replace(/^["']|["']$/g, ''));

  const requiredNmEntries = [
    'audiomotion-analyzer/package.json',
    'audiomotion-analyzer/src/**/*',
    'three/package.json',
    'three/build/three.module.js',
    'three/build/three.core.js',
    'three/examples/jsm/lines/**/*',
    'three/examples/jsm/postprocessing/**/*',
    'three/examples/jsm/shaders/**/*',
    'three/examples/jsm/utils/**/*',
    '!**/*.map',
    '!**/*.d.ts',
  ];
  for (const entry of requiredNmEntries) {
    assert.ok(nmEntries.includes(entry), `../node_modules filter must include '${entry}'`);
  }
  assert.equal(nmEntries.includes('audiomotion-analyzer/**/*'), false, 'must not bundle full audiomotion-analyzer directory');
  assert.equal(nmEntries.includes('audiomotion-analyzer/dist/**/*'), false, 'must not bundle audiomotion-analyzer/dist');
  assert.equal(nmEntries.includes('three/examples/jsm/**/*'), false, 'must not bundle entire three/examples/jsm directory');
  assert.equal(nmEntries.includes('three/src/**/*'), false, 'must not bundle three/src');

  // Build-Sonora-Installer.cmd encoding & hygiene
  const hasBom = buildCmdBuf.length >= 3 && buildCmdBuf[0] === 0xef && buildCmdBuf[1] === 0xbb && buildCmdBuf[2] === 0xbf;
  assert.equal(hasBom, false, 'Build-Sonora-Installer.cmd must not contain a UTF-8 BOM');
  assert.ok((buildCmd.match(/\r\n/g) || []).length > 0, 'Build-Sonora-Installer.cmd must use CRLF line endings');
  assert.equal((buildCmd.match(/(?<!\r)\n/g) || []).length, 0, 'Build-Sonora-Installer.cmd must have zero bare LF endings');
  assert.equal((buildCmd.match(/\r(?!\n)/g) || []).length, 0, 'Build-Sonora-Installer.cmd must have zero bare CR endings');

  // Banner, flags, smart skip, and build steps
  assert.ok(
    buildCmd.includes('Sonora v9.2.0 - Windows 11 Desktop Suite Builder'),
    'Build-Sonora-Installer.cmd must display v9.2.0 banner'
  );
  assert.match(buildCmd, /if\s+\/i\s+"%~1"=="--fast"/i, 'Build-Sonora-Installer.cmd must parse --fast case-insensitively');
  assert.match(buildCmd, /if\s+\/i\s+"%~1"=="--reinstall"/i, 'Build-Sonora-Installer.cmd must parse --reinstall case-insensitively');
  assert.match(buildCmd, /if\s+\/i\s+"%~1"=="--no-pause"/i, 'Build-Sonora-Installer.cmd must parse --no-pause case-insensitively');
  assert.ok(buildCmd.includes('node_modules\\electron\\dist\\electron.exe'), 'must check electron.exe before skipping npm install');
  assert.ok(buildCmd.includes('node_modules\\.bin\\electron-builder.cmd'), 'must check electron-builder.cmd before skipping npm install');
  assert.ok(buildCmd.includes('call npm.cmd install --no-audit --no-fund --no-package-lock'));
  assert.ok(buildCmd.includes('node scripts/generate-desktop-assets.mjs'));
  assert.ok(buildCmd.includes('call npm.cmd run build'));
  assert.ok(buildCmd.includes('call npx.cmd electron-builder --win dir --x64 --publish never'));
  assert.ok(buildCmd.includes('call npx.cmd electron-builder --win nsis --x64 --publish never'));
  assert.ok(buildCmd.includes('Compressing Sonora-Setup-9.2.0-x64.exe'));
  assert.ok(buildCmd.includes('dist\\Sonora-Setup-9.2.0-x64.exe'));
  assert.ok(buildCmd.includes('dist\\win-unpacked\\Sonora.exe'));
  assert.doesNotMatch(buildCmd, /\b(?:chrome|msedge|firefox)(?:\.exe)?\b|https?:|localhost:\d+|\.html\b/i);
});
