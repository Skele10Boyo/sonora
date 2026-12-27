import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');

test('Windows virtual audio driver auto-installer enforces TLS, signature verification, and safe archive extraction', () => {
  const ps1Path = path.join(rootDir, 'app', 'audio-router', 'install-virtual-driver.ps1');
  assert.ok(fs.existsSync(ps1Path), 'install-virtual-driver.ps1 must exist');
  const ps1 = fs.readFileSync(ps1Path, 'utf8');

  assert.match(ps1, /SecurityProtocolType]::Tls12/, 'must enforce TLS 1.2+');
  assert.match(ps1, /Get-AuthenticodeSignature/, 'must verify Authenticode signature before executing driver binaries');
  assert.match(ps1, /StartsWith\(\$fullDest/, 'must guard zip extraction against path traversal');
  assert.match(ps1, /https:\/\/download\.vb-audio\.com\/Download_CABLE\//, 'must use official HTTPS VB-Audio CDN');
  assert.match(ps1, /VB-Audio\.Cable/, 'must support official Microsoft winget package');
  assert.match(ps1, /Test-VbAudioAuthenticodeSignature/, 'must define Test-VbAudioAuthenticodeSignature helper');
  assert.match(ps1, /BUREL/, 'must accept official BUREL VINCENT signer subject');
  assert.match(ps1, /423/, 'must verify official VB-Audio publisher serial number 423 734 177');
  assert.equal(/SonoraVirtualAudio\.sys/.test(ps1), false, 'must not reference removed unsigned SonoraVirtualAudio.sys');

  const routerPs1 = fs.readFileSync(path.join(rootDir, 'app', 'audio-router', 'win-audio-router.ps1'), 'utf8');
  assert.match(routerPs1, /'recover'/, 'win-audio-router.ps1 must support recover action');
  assert.match(routerPs1, /Size\s*=\s*24/, 'PropVariant must declare explicit 64-bit Size = 24');
  assert.match(routerPs1, /PropVariantClear/, 'GetName must call PropVariantClear in finally');
});

test('Windows batch and PowerShell scripts use pure CRLF without UTF-8 BOM', () => {
  const winScripts = [
    'Install-Audio-Driver.cmd',
    'Build-Sonora-Installer.cmd',
    path.join('app', 'audio-router', 'install-virtual-driver.ps1'),
    path.join('app', 'audio-router', 'win-audio-router.ps1'),
  ];
  for (const rel of winScripts) {
    const buf = fs.readFileSync(path.join(rootDir, rel));
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.equal(hasBom, false, `${rel} must not contain a UTF-8 BOM`);
    const text = buf.toString('utf8');
    const crlfCount = (text.match(/\r\n/g) || []).length;
    const bareLfCount = text.replace(/\r\n/g, '').match(/\n/g)?.length || 0;
    assert.ok(crlfCount > 0, `${rel} must contain CRLF line endings`);
    assert.equal(bareLfCount, 0, `${rel} must not contain bare LF line endings`);
  }
});

test('Windows .cmd launchers and Electron IPC wire the automated virtual audio driver installer end-to-end', () => {
  const driverCmd = fs.readFileSync(path.join(rootDir, 'Install-Audio-Driver.cmd'), 'utf8');
  const buildCmd = fs.readFileSync(path.join(rootDir, 'Build-Sonora-Installer.cmd'), 'utf8');
  const mainCjs = fs.readFileSync(path.join(rootDir, 'app', 'desktop', 'main.cjs'), 'utf8');
  const preloadCjs = fs.readFileSync(path.join(rootDir, 'app', 'desktop', 'preload.cjs'), 'utf8');
  const endpointsCjs = fs.readFileSync(path.join(rootDir, 'app', 'desktop', 'windows-audio-endpoints.cjs'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'app.js'), 'utf8');

  assert.match(driverCmd, /install-virtual-driver\.ps1/);
  assert.match(driverCmd, /disabledelayedexpansion/i);
  assert.match(buildCmd, /electron-builder/);
  assert.match(buildCmd, /generate-desktop-assets\.mjs/);
  assert.match(buildCmd, /disabledelayedexpansion/i);
  assert.match(mainCjs, /ipcMain\.handle\('install-dsp-driver'/);
  assert.match(mainCjs, /ipcMain\.handle\('recover-dsp-bridge'/);
  assert.match(mainCjs, /recoverOnStartup\s*\(/);
  assert.match(endpointsCjs, /['"]recover['"]/);
  assert.match(preloadCjs, /installDspDriver:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('install-dsp-driver'\)/);
  assert.match(preloadCjs, /recoverDspBridge:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('recover-dsp-bridge'\)/);
  assert.match(indexHtml, /id="btnInstallDspDriver"/);
  assert.match(appJs, /(?:desktopBridge|window\.sonoraDesktop|window\.desktop)\?\.installDspDriver/);
});
