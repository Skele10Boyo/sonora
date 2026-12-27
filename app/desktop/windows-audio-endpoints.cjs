'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');

const SENTINEL_FILENAME = 'audio-endpoint-sentinel.json';
const LEGACY_STATE_FILENAME = 'dsp-bridge-state.json';
const SAFE_ENDPOINT_ID_RE = /^[\w{}.\-:\\() ]{1,160}$/;
const ALLOWED_ACTIONS = new Set(['list', 'status', 'start', 'stop', 'recover']);

function getSentinelFilePath(appDataDir) {
  if (!appDataDir || typeof appDataDir !== 'string') return '';
  return path.join(appDataDir, 'Sonora', SENTINEL_FILENAME);
}

function getLegacyStateFilePath(appDataDir) {
  if (!appDataDir || typeof appDataDir !== 'string') return '';
  return path.join(appDataDir, 'Sonora', LEGACY_STATE_FILENAME);
}

function readJsonFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readEndpointSentinel(appDataDir) {
  return readJsonFile(getSentinelFilePath(appDataDir));
}

function writeEndpointSentinel(appDataDir, data) {
  const filePath = getSentinelFilePath(appDataDir);
  if (!filePath) return false;
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

function clearEndpointSentinel(appDataDir) {
  for (const filePath of [getSentinelFilePath(appDataDir), getLegacyStateFilePath(appDataDir)]) {
    if (!filePath) continue;
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }
}

function isFileActiveOrCorrupt(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return true;
    return parsed.active === true;
  } catch {
    return true;
  }
}

function hasActiveEndpointSentinel(appDataDir) {
  return (
    isFileActiveOrCorrupt(getSentinelFilePath(appDataDir)) ||
    isFileActiveOrCorrupt(getLegacyStateFilePath(appDataDir))
  );
}

function isValidWorkArea(area) {
  return Boolean(
    area &&
    Number.isFinite(area.x) &&
    Number.isFinite(area.y) &&
    Number.isFinite(area.width) &&
    Number.isFinite(area.height) &&
    area.width > 0 &&
    area.height > 0
  );
}

function validateWindowBounds(savedBounds, displays, fallback = { width: 1440, height: 860 }) {
  const maximized = Boolean(savedBounds && savedBounds.maximized);
  const validDisplays = Array.isArray(displays)
    ? displays.filter((d) => d && isValidWorkArea(d.workArea))
    : [];

  const fbWidth = Number.isFinite(fallback?.width) && fallback.width > 0 ? fallback.width : 1440;
  const fbHeight = Number.isFinite(fallback?.height) && fallback.height > 0 ? fallback.height : 860;

  if (!validDisplays.length) {
    return {
      x: 0,
      y: 0,
      width: Math.round(Math.max(640, fbWidth)),
      height: Math.round(Math.max(420, fbHeight)),
      maximized,
    };
  }

  const hasValidSaved = Boolean(
    savedBounds &&
    typeof savedBounds === 'object' &&
    Number.isFinite(savedBounds.x) &&
    Number.isFinite(savedBounds.y) &&
    Number.isFinite(savedBounds.width) &&
    Number.isFinite(savedBounds.height) &&
    savedBounds.width > 0 &&
    savedBounds.height > 0
  );

  if (hasValidSaved) {
    let bestArea = null;
    let bestOverlap = 0;

    for (const d of validDisplays) {
      const wa = d.workArea;
      const overlapX = Math.min(savedBounds.x + savedBounds.width, wa.x + wa.width) - Math.max(savedBounds.x, wa.x);
      const overlapY = Math.min(savedBounds.y + savedBounds.height, wa.y + wa.height) - Math.max(savedBounds.y, wa.y);
      if (overlapX >= 120 && overlapY >= 60) {
        const area = overlapX * overlapY;
        if (area > bestOverlap) {
          bestOverlap = area;
          bestArea = wa;
        }
      }
    }

    if (bestArea) {
      const minW = Math.min(640, bestArea.width);
      const minH = Math.min(420, bestArea.height);
      const width = Math.round(Math.min(Math.max(savedBounds.width, minW), bestArea.width));
      const height = Math.round(Math.min(Math.max(savedBounds.height, minH), bestArea.height));
      return {
        x: Math.round(savedBounds.x),
        y: Math.round(savedBounds.y),
        width,
        height,
        maximized,
      };
    }
  }

  const primaryArea = (validDisplays.find((d) => d.isPrimary) || validDisplays[0]).workArea;
  const rawW = Number.isFinite(savedBounds?.width) && savedBounds.width > 0 ? savedBounds.width : fbWidth;
  const rawH = Number.isFinite(savedBounds?.height) && savedBounds.height > 0 ? savedBounds.height : fbHeight;
  const minW = Math.min(640, primaryArea.width);
  const minH = Math.min(420, primaryArea.height);
  const width = Math.round(Math.min(Math.max(rawW, minW), primaryArea.width));
  const height = Math.round(Math.min(Math.max(rawH, minH), primaryArea.height));
  const x = Math.round(primaryArea.x + (primaryArea.width - width) / 2);
  const y = Math.round(primaryArea.y + (primaryArea.height - height) / 2);

  return { x, y, width, height, maximized };
}

function sanitizeTargetId(candidate) {
  if (typeof candidate !== 'string' || !candidate.trim()) return '';
  return SAFE_ENDPOINT_ID_RE.test(candidate) ? candidate : '';
}

function parseJsonOutput(stdout) {
  const clean = String(stdout || '').replace(/^\uFEFF/, '').trim() || '{}';
  return JSON.parse(clean);
}

function createWindowsAudioEndpointManager({
  appDataDir,
  routerScriptPath,
  driverScriptPath,
  platform = process.platform,
  execFileFn = execFile,
  execFileSyncFn = execFileSync,
} = {}) {
  let bridgeActive = false;

  function readSavedOrLegacy() {
    return readEndpointSentinel(appDataDir) || readJsonFile(getLegacyStateFilePath(appDataDir));
  }

  function runRouter(action, targetId = '') {
    if (!ALLOWED_ACTIONS.has(action)) {
      return Promise.resolve({ ok: false, error: 'Invalid router action' });
    }
    if (platform !== 'win32') {
      return Promise.resolve({
        ok: false,
        platformUnsupported: true,
        driverInstalled: false,
        bridgeActive: false,
        physicalOutputs: [],
        error: 'Windows Core Audio Virtual DSP Bridge runs on Windows desktop builds.',
      });
    }
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      routerScriptPath,
      '-Action',
      action,
    ];
    const safeTarget = sanitizeTargetId(targetId);
    if (safeTarget) args.push('-TargetId', safeTarget);

    return new Promise((resolve) => {
      execFileFn('powershell.exe', args, { timeout: 12000, windowsHide: true }, (err, stdout) => {
        if (err && !stdout) {
          resolve({ ok: false, error: err.message || 'Audio router failed' });
          return;
        }
        try {
          const parsed = parseJsonOutput(stdout);
          if (typeof parsed.bridgeActive === 'boolean') {
            bridgeActive = parsed.bridgeActive;
          }
          resolve(parsed);
        } catch {
          resolve({ ok: false, error: 'Invalid JSON from Windows audio router' });
        }
      });
    });
  }

  function listOutputs() {
    return runRouter('list');
  }

  function getStatus() {
    return runRouter('status');
  }

  async function startBridge() {
    const parsed = await runRouter('start');
    if (parsed && parsed.ok && parsed.bridgeActive) {
      try {
        writeEndpointSentinel(appDataDir, {
          schemaVersion: 1,
          active: true,
          pid: process.pid,
          previousDefaultId: parsed.previousDefaultId || '',
          previousDefaultName: parsed.previousDefaultName || '',
          virtualRenderId: parsed.virtualRenderId || '',
          virtualRenderName: parsed.virtualRenderName || '',
          virtualCaptureName: parsed.virtualCaptureName || '',
          updatedAt: new Date().toISOString(),
        });
      } catch {}
    }
    return parsed;
  }

  async function stopBridge(restoreId = '') {
    if (platform !== 'win32') return runRouter('stop');
    const sentinel = readSavedOrLegacy();
    const rawCandidate = typeof restoreId === 'string' && restoreId.trim()
      ? restoreId
      : (typeof sentinel?.previousDefaultId === 'string' ? sentinel.previousDefaultId : '');
    const validTarget = sanitizeTargetId(rawCandidate);
    const parsed = await runRouter('stop', validTarget);
    clearEndpointSentinel(appDataDir);
    bridgeActive = false;
    return parsed;
  }

  async function recoverBridge() {
    if (platform !== 'win32') return runRouter('recover');
    const sentinel = readSavedOrLegacy();
    const hasLegacy = Boolean(getLegacyStateFilePath(appDataDir) && fs.existsSync(getLegacyStateFilePath(appDataDir)));
    const savedId = sanitizeTargetId(sentinel?.previousDefaultId);
    const parsed = await runRouter('recover');

    // win-audio-router.ps1 -Action recover only reads dsp-bridge-state.json; if the
    // sentinel holds a valid previousDefaultId and recover failed, didn't restore, or
    // lacked the legacy state file, follow up with -Action stop -TargetId <savedId>.
    if (savedId && (!parsed?.ok || (parsed?.recovered !== false && (!parsed?.restored || !hasLegacy)))) {
      const stopRes = await runRouter('stop', savedId);
      clearEndpointSentinel(appDataDir);
      bridgeActive = false;
      return {
        ...parsed,
        ok: Boolean(parsed?.ok || stopRes?.ok),
        recovered: true,
        restored: Boolean(stopRes?.restored || parsed?.restored),
        bridgeActive: false,
      };
    }

    clearEndpointSentinel(appDataDir);
    bridgeActive = false;
    return parsed;
  }

  async function recoverOnStartup() {
    if (platform !== 'win32') {
      return {
        ok: false,
        platformUnsupported: true,
        recovered: false,
        bridgeActive: false,
      };
    }
    if (!hasActiveEndpointSentinel(appDataDir)) {
      return { ok: true, recovered: false, bridgeActive: false };
    }
    return recoverBridge();
  }

  function restoreWinAudioSync({ force = false } = {}) {
    if (platform !== 'win32') return false;
    if (!force && !bridgeActive && !hasActiveEndpointSentinel(appDataDir)) return false;
    try {
      const sentinel = readSavedOrLegacy();
      const validTarget = sanitizeTargetId(sentinel?.previousDefaultId);
      const args = [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        routerScriptPath,
      ];
      if (validTarget) {
        args.push('-Action', 'stop', '-TargetId', validTarget);
      } else if (force) {
        args.push('-Action', 'recover');
      } else {
        args.push('-Action', 'stop');
      }
      execFileSyncFn('powershell.exe', args, { timeout: 12000, windowsHide: true });
      clearEndpointSentinel(appDataDir);
      bridgeActive = false;
      return true;
    } catch {
      return false;
    }
  }

  function installDriver() {
    if (platform !== 'win32') {
      return Promise.resolve({
        ok: false,
        platformUnsupported: true,
        installed: false,
        error: 'The automated Windows Virtual Audio Driver installer runs on Windows desktop builds (or run Install-Sonora-Audio-Driver.bat on Windows).',
      });
    }
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      driverScriptPath,
      '-Json',
    ];
    return new Promise((resolve) => {
      execFileFn('powershell.exe', args, { timeout: 180000, windowsHide: true }, (err, stdout) => {
        const raw = String(stdout || '').replace(/^\uFEFF/, '').trim();
        if (raw) {
          try {
            resolve(JSON.parse(raw));
            return;
          } catch {}
        }
        resolve({
          ok: false,
          installed: false,
          error: (err && err.message) || 'Driver installation failed or was cancelled at the UAC prompt.',
        });
      });
    });
  }

  return {
    listOutputs,
    getStatus,
    startBridge,
    stopBridge,
    recoverBridge,
    recoverOnStartup,
    restoreWinAudioSync,
    installDriver,
  };
}

module.exports = {
  SENTINEL_FILENAME,
  LEGACY_STATE_FILENAME,
  SAFE_ENDPOINT_ID_RE,
  getSentinelFilePath,
  readEndpointSentinel,
  writeEndpointSentinel,
  clearEndpointSentinel,
  hasActiveEndpointSentinel,
  validateWindowBounds,
  createWindowsAudioEndpointManager,
};
