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
  assert.match(ps1, /SonoraVirtualAudio\.sys/, 'must support locally provided WHQL-signed SonoraVirtualAudio.sys');
});

test('Windows batch launchers and Electron IPC wire the automated virtual audio driver installer end-to-end', () => {
  const standaloneBat = fs.readFileSync(path.join(rootDir, 'Install-Sonora-Audio-Driver.bat'), 'utf8');
  const upgradeBat = fs.readFileSync(path.join(rootDir, 'Install-Or-Upgrade-Sonora.bat'), 'utf8');
  const mainJs = fs.readFileSync(path.join(rootDir, 'app', 'main.js'), 'utf8');
  const preloadJs = fs.readFileSync(path.join(rootDir, 'app', 'preload.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'app.js'), 'utf8');

  assert.match(standaloneBat, /install-virtual-driver\.ps1/);
  assert.match(upgradeBat, /install-virtual-driver\.ps1/);
  assert.match(mainJs, /ipcMain\.handle\('install-dsp-driver'/);
  assert.match(preloadJs, /installDspDriver:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('install-dsp-driver'\)/);
  assert.match(indexHtml, /id="btnInstallDspDriver"/);
  assert.match(appJs, /window\.desktop\?\.installDspDriver/);
});
