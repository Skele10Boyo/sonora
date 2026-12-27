import path from 'node:path';
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const {
  app, BrowserWindow, protocol, session, ipcMain, Menu, Tray, dialog,
  desktopCapturer, powerSaveBlocker, screen, nativeImage, globalShortcut,
} = require('electron');

const ROOT = path.resolve(__dirname);
const UNPACKED_ROOT = ROOT.replace(/app\.asar([/\\]|$)/, 'app.asar.unpacked$1');
const WIN_AUDIO_ROUTER_SCRIPT = path.join(UNPACKED_ROOT, 'audio-router', 'win-audio-router.ps1');
const WIN_DRIVER_INSTALL_SCRIPT = path.join(UNPACKED_ROOT, 'audio-router', 'install-virtual-driver.ps1');
const SAFE_ENDPOINT_ID_RE = /^[\w{}.\-:\\() ]{1,160}$/;
let dspBridgeActive = false;

function getBridgeStateFilePath() {
  try {
    return path.join(app.getPath('appData'), 'Sonora', 'dsp-bridge-state.json');
  } catch {
    return '';
  }
}

function hasStaleBridgeStateFile() {
  const file = getBridgeStateFilePath();
  if (!file || !fs.existsSync(file)) return false;
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed?.active === true;
  } catch {
    return true;
  }
}

function runWinAudioRouter(action, targetId = '') {
  const allowed = new Set(['list', 'status', 'start', 'stop', 'recover']);
  if (!allowed.has(action)) return Promise.resolve({ ok: false, error: 'Invalid router action' });
  if (process.platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      platformUnsupported: true,
      driverInstalled: false,
      bridgeActive: false,
      physicalOutputs: [],
      error: 'Windows Core Audio Virtual DSP Bridge runs on Windows desktop builds.',
    });
  }
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', WIN_AUDIO_ROUTER_SCRIPT, '-Action', action];
  if (targetId && typeof targetId === 'string' && SAFE_ENDPOINT_ID_RE.test(targetId)) {
    args.push('-TargetId', targetId);
  }
  return new Promise((resolve) => {
    execFile('powershell.exe', args, { timeout: 12000, windowsHide: true }, (err, stdout) => {
      if (err && !stdout) {
        resolve({ ok: false, error: err.message || 'Audio router failed' });
        return;
      }
      try {
        const clean = String(stdout || '').replace(/^\uFEFF/, '').trim() || '{}';
        const parsed = JSON.parse(clean);
        if (typeof parsed.bridgeActive === 'boolean') dspBridgeActive = parsed.bridgeActive;
        resolve(parsed);
      } catch {
        resolve({ ok: false, error: 'Invalid JSON from Windows audio router' });
      }
    });
  });
}

function restoreWinAudioSync() {
  if (process.platform !== 'win32' || (!dspBridgeActive && !hasStaleBridgeStateFile())) return;
  try {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', WIN_AUDIO_ROUTER_SCRIPT, '-Action', 'stop'],
      { timeout: 12000, windowsHide: true }
    );
    dspBridgeActive = false;
  } catch {}
}

function runWinDriverInstaller() {
  if (process.platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      platformUnsupported: true,
      installed: false,
      error: 'The automated Windows Virtual Audio Driver installer runs on Windows desktop builds (or run Install-Sonora-Audio-Driver.bat on Windows).',
    });
  }
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', WIN_DRIVER_INSTALL_SCRIPT, '-Json'];
  return new Promise((resolve) => {
    execFile('powershell.exe', args, { timeout: 180000, windowsHide: true }, (err, stdout) => {
      const raw = String(stdout || '').trim();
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
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.glsl': 'text/plain; charset=utf-8',
  '.frag': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Allow WebAudio & muted stream keep-alive elements to start immediately without gesture blocks
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.setAppUserModelId('com.sonora.audiomotion');

const enginePrefsFile = () => path.join(app.getPath('userData'), 'engine-prefs.json');
function readEnginePrefs() {
  try { return JSON.parse(fs.readFileSync(enginePrefsFile(), 'utf8')) || {}; } catch { return {}; }
}
function writeEnginePrefs(prefs) {
  try {
    fs.mkdirSync(path.dirname(enginePrefsFile()), { recursive: true });
    fs.writeFileSync(enginePrefsFile(), JSON.stringify(prefs, null, 2));
  } catch {}
}

const bootEnginePrefs = readEnginePrefs();
const bootUncappedFps = !!bootEnginePrefs.uncappedFps;
if (bootUncappedFps) {
  app.commandLine.appendSwitch('disable-frame-rate-limit');
  app.commandLine.appendSwitch('disable-gpu-vsync');
}

let win = null;
let tray = null;
let miniState = null;
let ghostMode = false;
let awakeId = null;
let saveTimer = null;

// Desktop / Application capture configuration controlled from Sonora's Audio Input Hub
let captureTargetId = '';
let captureNativePicker = false;

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function readWindowState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return null; }
}

function saveWindowState() {
  if (!win || win.isDestroyed() || miniState) return;
  try {
    const b = win.getBounds();
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch {}
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWindowState, 400);
}

function clampToScreen(bounds) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(Math.max(bounds.width, 640), area.width);
  const height = Math.min(Math.max(bounds.height, 420), area.height);
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width);
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height);
  return { x, y, width, height };
}

function loadAppIcon() {
  const order = process.platform === 'win32'
    ? ['icon.ico', 'icon.png', 'icon.svg']
    : ['icon.png', 'icon.ico', 'icon.svg'];
  for (const name of order) {
    const p = path.join(ROOT, 'assets', name);
    if (fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    }
  }
  return undefined;
}

function installDisplayMediaHandler(useSystemPicker = false) {
  captureNativePicker = !!useSystemPicker;
  const handler = (_request, callback) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
      if (!sources || !sources.length) return callback({});
      let chosen = null;
      if (captureTargetId) {
        chosen = sources.find((s) => s.id === captureTargetId) || null;
      }
      if (!chosen) {
        chosen = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
      }
      callback({ video: chosen, audio: 'loopback' });
    }).catch(() => callback({}));
  };

  try {
    session.defaultSession.setDisplayMediaRequestHandler(handler, {
      useSystemPicker: captureNativePicker,
    });
  } catch {
    session.defaultSession.setDisplayMediaRequestHandler(handler, {
      useSystemPicker: false,
    });
  }
}

function createTray() {
  try {
    const icon = loadAppIcon();
    if (!icon) return;
    tray = new Tray(icon.resize({ width: 16, height: 16 }));
    tray.setToolTip('Sonora — Audio Spectrum Studio');
    const rebuildMenu = () => {
      const menu = Menu.buildFromTemplate([
        { label: 'Show Sonora', click: () => { if (win) { win.show(); win.focus(); } } },
        { type: 'separator' },
        { label: 'Capture System Audio', click: () => win?.webContents.send('tray-command', 'capture-system') },
        { label: 'Audio Input Hub…', click: () => { if (win) { win.show(); win.focus(); win.webContents.send('tray-command', 'open-sources'); } } },
        { type: 'separator' },
        { label: 'Next Visual', click: () => win?.webContents.send('tray-command', 'next-preset') },
        { label: 'Shuffle Visual', click: () => win?.webContents.send('tray-command', 'shuffle-preset') },
        { label: 'Cycle Layout', click: () => win?.webContents.send('tray-command', 'cycle-ui') },
        { label: 'Toggle Minimal Bar', click: () => win?.webContents.send('tray-command', 'toggle-mini') },
        {
          label: 'Disable Ghost Click-Through',
          enabled: ghostMode,
          click: () => setGhost(false),
        },
        { type: 'separator' },
        { label: 'Quit Sonora', click: () => app.quit() },
      ]);
      tray.setContextMenu(menu);
    };
    rebuildMenu();
    tray.on('click', () => {
      if (!win) return;
      if (win.isVisible()) win.focus();
      else win.show();
    });
    tray._rebuildMenu = rebuildMenu;
  } catch {}
}

function setGhost(on) {
  if (!win) return false;
  ghostMode = !!on;
  win.setIgnoreMouseEvents(ghostMode, { forward: true });
  win.setAlwaysOnTop(ghostMode ? true : false);
  win.setOpacity(ghostMode ? 0.72 : 1.0);
  tray?._rebuildMenu?.();
  return ghostMode;
}

function createWindow() {
  const saved = readWindowState();
  const base = saved ? clampToScreen(saved) : { width: 1400, height: 860 };

  win = new BrowserWindow({
    ...base,
    minWidth: 520,
    minHeight: 148,
    backgroundColor: '#07090d',
    show: false,
    autoHideMenuBar: true,
    title: 'Sonora — Audio Spectrum Studio',
    icon: loadAppIcon(),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  win.setMenuBarVisibility(false);
  if (saved?.maximized) win.maximize();
  win.loadURL('app://local/renderer/index.html');
  win.once('ready-to-show', () => {
    try {
      const disp = screen.getDisplayMatching(win.getBounds());
      const hz = disp && disp.displayFrequency > 0 ? Math.round(disp.displayFrequency) : 120;
      win.webContents.setFrameRate(Math.min(240, Math.max(60, bootUncappedFps ? 240 : hz)));
    } catch {}
    win.show();
  });

  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('close', saveWindowState);

  win.webContents.on('before-input-event', (e, input) => {
    if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('render-process-gone', () => {
    restoreWinAudioSync();
  });
}

app.whenReady().then(() => {
  if (process.platform === 'win32' && hasStaleBridgeStateFile()) {
    runWinAudioRouter('recover').catch(() => {});
  }
  const rootPrefix = (ROOT + path.sep).toLowerCase();
  const parentNodeModules = path.resolve(ROOT, '..', 'node_modules');
  const parentNmPrefix = (parentNodeModules + path.sep).toLowerCase();
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    let rel;
    try {
      rel = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '');
    } catch {
      return new Response('bad request', { status: 400 });
    }
    if (!rel) rel = 'renderer/index.html';
    let file = path.resolve(ROOT, rel);
    if (!file.toLowerCase().startsWith(rootPrefix)) {
      return new Response('forbidden', { status: 403 });
    }
    if (!fs.existsSync(file) && rel.startsWith('node_modules/')) {
      const fallback = path.resolve(parentNodeModules, rel.slice('node_modules/'.length));
      if (fallback.toLowerCase().startsWith(parentNmPrefix) && fs.existsSync(fallback)) {
        file = fallback;
      }
    }
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, {
        headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' },
      });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });

  // Grant Web MIDI, Microphone, Audio Output & Display Loopback permissions cleanly for local Sonora studio
  const ALLOWED_PERMS = new Set([
    'midi', 'midiSysex', 'media', 'display-capture', 'audioCapture', 'desktopCapture', 'fullscreen',
  ]);
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMS.has(permission));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMS.has(permission));
  });

  installDisplayMediaHandler(false);

  Menu.setApplicationMenu(null);
  createWindow();
  createTray();

  try {
    globalShortcut.register('CommandOrControl+Shift+G', () => {
      if (ghostMode) setGhost(false);
    });
  } catch {}

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  restoreWinAudioSync();
  app.quit();
});
app.on('before-quit', () => {
  restoreWinAudioSync();
  globalShortcut.unregisterAll();
  if (awakeId !== null && powerSaveBlocker.isStarted(awakeId)) powerSaveBlocker.stop(awakeId);
});
process.on('SIGINT', () => {
  restoreWinAudioSync();
  process.exit(0);
});
process.on('SIGTERM', () => {
  restoreWinAudioSync();
  process.exit(0);
});
process.on('uncaughtException', (err) => {
  console.error('Sonora uncaught exception:', err);
  restoreWinAudioSync();
  process.exit(1);
});

/* ---------------- IPC Handlers ---------------- */

ipcMain.handle('list-capture-sources', async () => {
  try {
    const ownMediaId = win && !win.isDestroyed() ? win.getMediaSourceId() : '';
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    });
    return sources
      .filter((s) => s.id !== ownMediaId && !/^Sonora\b/i.test(s.name || ''))
      .map((s) => {
        const thumbUrl = s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '';
        const iconUrl = s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : '';
        return {
          id: s.id,
          name: s.name || (s.id.startsWith('screen:') ? 'Display' : 'Application Window'),
          kind: s.id.startsWith('screen:') ? 'screen' : 'window',
          displayId: s.display_id || '',
          thumb: thumbUrl,
          thumbnail: thumbUrl,
          icon: iconUrl,
          appIcon: iconUrl,
        };
      });
  } catch {
    return [];
  }
});

ipcMain.handle('set-capture-target', (_e, opts = {}) => {
  captureTargetId = typeof opts.sourceId === 'string' ? opts.sourceId : '';
  const wantNative = !!opts.useSystemPicker;
  if (wantNative !== captureNativePicker) {
    installDisplayMediaHandler(wantNative);
  }
  return { sourceId: captureTargetId, useSystemPicker: captureNativePicker };
});

ipcMain.handle('list-audio-outputs', async () => runWinAudioRouter('list'));

ipcMain.handle('get-dsp-bridge-status', async () => runWinAudioRouter('status'));

ipcMain.handle('start-dsp-bridge', async () => runWinAudioRouter('start'));

ipcMain.handle('stop-dsp-bridge', async (_e, opts = {}) => {
  const restoreId = typeof opts?.restoreId === 'string' ? opts.restoreId : '';
  return runWinAudioRouter('stop', restoreId);
});

ipcMain.handle('recover-dsp-bridge', async () => runWinAudioRouter('recover'));

ipcMain.handle('install-dsp-driver', async () => runWinDriverInstaller());

ipcMain.handle('always-on-top', (_e, value) => {
  if (!win) return false;
  const next = typeof value === 'boolean' ? value : !win.isAlwaysOnTop();
  win.setAlwaysOnTop(next);
  return next;
});

ipcMain.handle('is-always-on-top', () => (win ? win.isAlwaysOnTop() : false));

ipcMain.handle('toggle-fullscreen', () => {
  if (!win) return false;
  win.setFullScreen(!win.isFullScreen());
  return win.isFullScreen();
});

ipcMain.handle('set-mini', (_e, on) => {
  if (!win) return false;
  if (on && !miniState) {
    const b = win.getBounds();
    miniState = { bounds: b, pin: win.isAlwaysOnTop() };
    const area = screen.getDisplayMatching(b).workArea;
    const width = 560, height = 156;
    win.setAlwaysOnTop(true);
    win.setBounds({
      x: Math.min(Math.max(b.x + b.width - width, area.x), area.x + area.width - width),
      y: Math.min(Math.max(b.y + b.height - height, area.y), area.y + area.height - height),
      width,
      height,
    });
  } else if (!on && miniState) {
    win.setAlwaysOnTop(miniState.pin);
    win.setBounds(miniState.bounds);
    miniState = null;
  }
  return !!on;
});

ipcMain.handle('set-ghost-mode', (_e, on) => setGhost(on));

ipcMain.handle('set-opacity', (_e, alpha) => {
  if (!win) return 1;
  const clamped = Math.min(1, Math.max(0.25, Number(alpha) || 1));
  win.setOpacity(clamped);
  return clamped;
});

ipcMain.handle('keep-awake', (_e, on) => {
  try {
    if (on && awakeId === null) awakeId = powerSaveBlocker.start('prevent-display-sleep');
    if (!on && awakeId !== null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
  } catch {}
  return awakeId !== null;
});

ipcMain.handle('screenshot', async (_e, dataUrl) => {
  if (!win) return { saved: false };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const res = await dialog.showSaveDialog(win, {
    title: 'Save Visualization Snapshot',
    defaultPath: path.join(app.getPath('pictures'), `Sonora-${stamp}.png`),
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  if (res.canceled || !res.filePath) return { saved: false };
  if (dataUrl && typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
    fs.writeFileSync(res.filePath, Buffer.from(dataUrl.split(',')[1], 'base64'));
  } else {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(res.filePath, img.toPNG());
  }
  return { saved: true, path: res.filePath };
});

ipcMain.handle('save-video', async (_e, arrayBuf, filename) => {
  if (!win) return { saved: false };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const res = await dialog.showSaveDialog(win, {
    title: 'Save Visualization Clip',
    defaultPath: path.join(app.getPath('videos'), filename || `Sonora-${stamp}.webm`),
    filters: [{ name: 'WebM Video', extensions: ['webm'] }],
  });
  if (res.canceled || !res.filePath) return { saved: false };
  fs.writeFileSync(res.filePath, Buffer.from(arrayBuf));
  return { saved: true, path: res.filePath };
});

ipcMain.handle('quit', () => { app.quit(); return true; });

ipcMain.handle('set-login', (_e, on) => {
  app.setLoginItemSettings({ openAtLogin: !!on, path: process.execPath });
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('get-login', () => app.getLoginItemSettings().openAtLogin);

ipcMain.handle('get-display-info', () => {
  let refreshRate = 60;
  try {
    const disp = win && !win.isDestroyed()
      ? screen.getDisplayMatching(win.getBounds())
      : screen.getPrimaryDisplay();
    if (disp && disp.displayFrequency > 0) refreshRate = Math.round(disp.displayFrequency);
  } catch {}
  const prefs = readEnginePrefs();
  return {
    refreshRate,
    uncappedFps: !!prefs.uncappedFps,
    activeUncapped: bootUncappedFps,
  };
});

ipcMain.handle('set-frame-rate', (_e, fps) => {
  if (!win || win.isDestroyed()) return 0;
  const n = Number(fps) || 0;
  try {
    if (n <= 0) {
      const disp = screen.getDisplayMatching(win.getBounds());
      const hz = disp && disp.displayFrequency > 0 ? Math.round(disp.displayFrequency) : 240;
      win.webContents.setFrameRate(Math.min(240, Math.max(60, bootUncappedFps ? 240 : hz)));
      return 0;
    }
    const clamped = Math.min(240, Math.max(24, Math.round(n)));
    win.webContents.setFrameRate(clamped);
    return clamped;
  } catch {
    return 0;
  }
});

ipcMain.handle('set-uncapped-fps', (_e, on, relaunch = false) => {
  const prefs = readEnginePrefs();
  prefs.uncappedFps = !!on;
  writeEnginePrefs(prefs);
  if (relaunch) {
    restoreWinAudioSync();
    app.relaunch();
    app.exit(0);
  }
  return { uncappedFps: prefs.uncappedFps, activeUncapped: bootUncappedFps };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}
