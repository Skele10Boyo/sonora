'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BrowserWindow,
  protocol,
  session,
  ipcMain,
  Menu,
  Tray,
  dialog,
  desktopCapturer,
  powerMonitor,
  powerSaveBlocker,
  screen,
  nativeImage,
  globalShortcut,
} = require('electron');
const {
  validateWindowBounds,
  createWindowsAudioEndpointManager,
} = require('./windows-audio-endpoints.cjs');
const { createSmtcBridge } = require('./smtc-bridge.cjs');
const { createSessionResilienceManager } = require('./session-resilience.cjs');

const APP_ROOT = path.resolve(__dirname, '..');
const PACKAGE_ROOT = path.resolve(APP_ROOT, '..');
const UNPACKED_APP_ROOT = APP_ROOT.replace(/app\.asar([/\\]|$)/, 'app.asar.unpacked$1');
const WIN_AUDIO_ROUTER_SCRIPT = path.join(UNPACKED_APP_ROOT, 'audio-router', 'win-audio-router.ps1');
const WIN_DRIVER_INSTALL_SCRIPT = path.join(UNPACKED_APP_ROOT, 'audio-router', 'install-virtual-driver.ps1');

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

const SOUNDFIELD_MODES = [
  { id: 'off', label: 'Direct / Bypass' },
  { id: 'hall', label: 'Concert Hall' },
  { id: 'opera', label: 'Opera House' },
  { id: 'church', label: 'Cathedral / Church' },
  { id: 'jazz', label: 'Jazz Club' },
  { id: 'stadium', label: 'Stadium / Arena' },
  { id: 'studio', label: 'Live Studio' },
];
const SOUNDFIELD_MODE_IDS = new Set(SOUNDFIELD_MODES.map((m) => m.id));

const ALLOWED_PERMS = new Set([
  'media',
  'audioCapture',
  'speaker-selection',
  'display-capture',
  'desktopCapture',
  'midi',
  'midiSysex',
  'fullscreen',
]);

function getAppDataDir() {
  if (process.env.APPDATA) return process.env.APPDATA;
  try {
    return app.getPath('appData');
  } catch {
    return '';
  }
}

const audioManager = createWindowsAudioEndpointManager({
  appDataDir: getAppDataDir(),
  routerScriptPath: WIN_AUDIO_ROUTER_SCRIPT,
  driverScriptPath: WIN_DRIVER_INSTALL_SCRIPT,
});

// Early --restore-audio recovery shortcut before acquiring single-instance lock or creating UI
const isRestoreAudioCli = process.argv.includes('--restore-audio');
if (isRestoreAudioCli) {
  audioManager.restoreWinAudioSync({ force: true });
  app.exit(0);
} else {
  const enginePrefsFile = () => path.join(app.getPath('userData'), 'engine-prefs.json');

  function readEnginePrefs() {
    try {
      return JSON.parse(fs.readFileSync(enginePrefsFile(), 'utf8')) || {};
    } catch {
      return {};
    }
  }

  function writeEnginePrefs(prefs) {
    try {
      fs.mkdirSync(path.dirname(enginePrefsFile()), { recursive: true });
      fs.writeFileSync(enginePrefsFile(), JSON.stringify(prefs, null, 2), 'utf8');
    } catch {}
  }

  const bootEnginePrefs = readEnginePrefs();
  const bootUncappedFps = Boolean(bootEnginePrefs.uncappedFps);

  // Discrete GPU & pro-audio switches must be applied before app.whenReady()
  process.env.SHIM_MCCOMPAT = '0x800000001';
  if (process.platform === 'win32') app.commandLine.appendSwitch('use-angle', 'd3d11');
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  if (bootUncappedFps) {
    app.commandLine.appendSwitch('disable-frame-rate-limit');
    app.commandLine.appendSwitch('disable-gpu-vsync');
  }

  app.setAppUserModelId('com.sonora.audiostudio');

  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
  ]);

  let win = null;
  let popoutWin = null;
  let resilienceManager = null;
  let popoutOnSecondary = false;
  let titleBarOverlayTheme = { color: '#0b0e14', symbolColor: '#e2e8f0' };
  let titleBarOverlayMainHeight = 46;
  const POPOUT_TITLEBAR_HEIGHT = 42;
  let displayListenersRegistered = false;
  let tray = null;
  let miniState = null;
  let ghostMode = false;
  let awakeId = null;
  let saveTimer = null;
  let isQuitting = false;
  let hiddenToTray = false;
  let closeToTray = typeof bootEnginePrefs.closeToTray === 'boolean'
    ? bootEnginePrefs.closeToTray
    : process.platform === 'win32';

  // Desktop / Application capture configuration controlled from Sonora's Audio Input Hub
  let captureTargetId = '';
  let captureNativePicker = false;

  const trayDspState = {
    dryBypass: false,
    soundfieldMode: 'off',
    bridgeActive: false,
  };

  const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

  function readWindowState() {
    try {
      return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    } catch {
      return null;
    }
  }

  function saveWindowState() {
    if (!win || win.isDestroyed() || miniState || win.isMinimized()) return;
    try {
      const b = typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : win.getBounds();
      fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
      fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }), 'utf8');
    } catch {}
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveWindowState, 400);
  }

  function setCloseToTrayPref(enabled) {
    closeToTray = Boolean(enabled);
    const prefs = readEnginePrefs();
    prefs.closeToTray = closeToTray;
    writeEnginePrefs(prefs);
    tray?._rebuildMenu?.();
    return closeToTray;
  }

  function loadAppIcon() {
    const candidates = [
      path.join(PACKAGE_ROOT, 'build', 'icon.ico'),
      path.join(APP_ROOT, 'assets', 'icon.ico'),
      path.join(APP_ROOT, 'assets', 'icon.png'),
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          const img = nativeImage.createFromPath(p);
          if (!img.isEmpty()) return img;
        }
      } catch {}
    }
    return undefined;
  }

  function resolveSafeUnder(baseDir, relPath) {
    if (!baseDir) return null;
    const candidate = path.resolve(baseDir, relPath);
    const rel = path.relative(baseDir, candidate);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel)) {
      return null;
    }
    return candidate;
  }

  function isExistingFile(filePath) {
    try {
      return Boolean(filePath && fs.statSync(filePath).isFile());
    } catch {
      return false;
    }
  }

  function getVisibilityState(overrides = {}) {
    const alive = Boolean(win && !win.isDestroyed());
    const visible = alive ? win.isVisible() : false;
    const minimized = alive ? win.isMinimized() : false;
    const state = {
      hiddenToTray: Boolean(hiddenToTray),
      minimized,
      visible,
      pauseVisuals: !visible || minimized || Boolean(hiddenToTray),
      keepAudioDspLive: true,
    };
    return { ...state, ...overrides };
  }

  function emitVisibilityState(overrides = {}) {
    const state = getVisibilityState(overrides);
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('sonora:visibility-state', state);
      } catch {}
    }
    return state;
  }

  function sendTrayDspCommand(type, value, legacyCmd) {
    if (!win || win.isDestroyed()) return;
    try {
      win.webContents.send('sonora:tray-dsp-command', { type, value });
      if (legacyCmd) win.webContents.send('tray-command', legacyCmd);
    } catch {}
  }

  function hideToTray() {
    if (!win || win.isDestroyed()) return false;
    hiddenToTray = true;
    win.hide();
    tray?._rebuildMenu?.();
    emitVisibilityState({ hiddenToTray: true, visible: false, pauseVisuals: true });
    return true;
  }

  function showFromTray() {
    if (!win || win.isDestroyed()) {
      hiddenToTray = false;
      createWindow();
      return;
    }
    hiddenToTray = false;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    tray?._rebuildMenu?.();
    emitVisibilityState({ hiddenToTray: false, minimized: false, visible: true, pauseVisuals: false });
  }

  function installDisplayMediaHandler(useSystemPicker = false) {
    captureNativePicker = Boolean(useSystemPicker);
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

  function setGhost(on) {
    if (!win || win.isDestroyed()) return false;
    ghostMode = Boolean(on);
    win.setIgnoreMouseEvents(ghostMode, { forward: true });
    win.setAlwaysOnTop(ghostMode ? true : false);
    win.setOpacity(ghostMode ? 0.72 : 1.0);
    tray?._rebuildMenu?.();
    return ghostMode;
  }

  function createTray() {
    try {
      const icon = loadAppIcon();
      if (!icon) return;
      tray = new Tray(icon.resize({ width: 16, height: 16 }));
      tray.setToolTip('Sonora — Audio Spectrum Studio');

      const rebuildMenu = () => {
        const isShown = Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !hiddenToTray);
        const menu = Menu.buildFromTemplate([
          {
            label: isShown ? 'Minimize to Tray (Background Speaker DSP)' : 'Show Sonora',
            click: () => {
              if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !hiddenToTray) {
                hideToTray();
              } else {
                showFromTray();
              }
            },
          },
          { type: 'separator' },
          {
            label: 'A/B Dry Bypass',
            type: 'checkbox',
            checked: Boolean(trayDspState.dryBypass),
            click: (item) => {
              trayDspState.dryBypass = Boolean(item.checked);
              sendTrayDspCommand('dry-bypass', trayDspState.dryBypass, 'toggle-dry-bypass');
              tray?._rebuildMenu?.();
            },
          },
          {
            label: 'Soundfield Mode',
            submenu: SOUNDFIELD_MODES.map((mode) => ({
              label: mode.label,
              type: 'radio',
              checked: trayDspState.soundfieldMode === mode.id,
              click: () => {
                trayDspState.soundfieldMode = mode.id;
                sendTrayDspCommand('soundfield-mode', mode.id, `soundfield:${mode.id}`);
                tray?._rebuildMenu?.();
              },
            })),
          },
          { type: 'separator' },
          {
            label: 'VB-Cable Driver Setup…',
            click: () => {
              showFromTray();
              sendTrayDspCommand('install-driver', true, 'open-sources');
            },
          },
          {
            label: 'Restore Physical Speakers',
            click: async () => {
              await audioManager.stopBridge();
              trayDspState.bridgeActive = false;
              sendTrayDspCommand('restore-speakers', true, 'restore-speakers');
              tray?._rebuildMenu?.();
            },
          },
          {
            label: 'Close Button Minimizes to Tray',
            type: 'checkbox',
            checked: closeToTray,
            click: (item) => {
              setCloseToTrayPref(Boolean(item.checked));
            },
          },
          { type: 'separator' },
          {
            label: 'Quit Sonora',
            click: () => {
              isQuitting = true;
              app.quit();
            },
          },
        ]);
        tray.setContextMenu(menu);
      };

      rebuildMenu();
      tray.on('click', () => {
        if (!win || win.isDestroyed()) return;
        if (win.isVisible() && !win.isMinimized() && !hiddenToTray) {
          hideToTray();
        } else {
          showFromTray();
        }
      });
      tray.on('double-click', () => showFromTray());
      tray._rebuildMenu = rebuildMenu;
    } catch {}
  }

  function broadcastSmtcUpdate(state) {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('sonora:smtc-update', state);
      } catch {}
    }
    if (popoutWin && !popoutWin.isDestroyed()) {
      try {
        popoutWin.webContents.send('sonora:smtc-update', state);
      } catch {}
    }
  }

  const smtcBridge = createSmtcBridge({
    nativeImageMod: nativeImage,
    onUpdate: broadcastSmtcUpdate,
  });

  function getNormalizedDisplays() {
    try {
      const primary = typeof screen.getPrimaryDisplay === 'function' ? screen.getPrimaryDisplay() : null;
      const all = screen.getAllDisplays() || [];
      return all.map((d) => ({
        ...d,
        isPrimary: Boolean(primary && d && d.id === primary.id),
      }));
    } catch {
      return [];
    }
  }

  function resolveDisplayFrameRate(targetWin, targetDisplay = null) {
    if (bootUncappedFps) return 240;
    let disp = targetDisplay;
    if (!disp && targetWin && !targetWin.isDestroyed()) {
      try {
        disp = screen.getDisplayMatching(targetWin.getBounds());
      } catch {}
    }
    const hz = disp && disp.displayFrequency > 0 ? Math.round(disp.displayFrequency) : 120;
    return Math.min(240, Math.max(60, hz));
  }

  function applyDisplayFrameRate(targetWin, targetDisplay = null) {
    if (!targetWin || targetWin.isDestroyed()) return 0;
    try {
      const fps = resolveDisplayFrameRate(targetWin, targetDisplay);
      if (targetWin.webContents && !targetWin.webContents.isDestroyed()) {
        targetWin.webContents.setFrameRate(fps);
        return fps;
      }
    } catch {}
    return 0;
  }

  function applyTitleBarOverlay(targetWin, height) {
    if (
      !targetWin ||
      targetWin.isDestroyed() ||
      process.platform !== 'win32' ||
      typeof targetWin.setTitleBarOverlay !== 'function'
    ) {
      return false;
    }
    try {
      targetWin.setTitleBarOverlay({
        color: titleBarOverlayTheme.color,
        symbolColor: titleBarOverlayTheme.symbolColor,
        height,
      });
      return true;
    } catch {
      return false;
    }
  }

  function updatePopoutSecondaryFlag(displays) {
    if (!popoutWin || popoutWin.isDestroyed()) {
      popoutOnSecondary = false;
      return;
    }
    try {
      if (!Array.isArray(displays) || displays.length <= 1) {
        popoutOnSecondary = false;
        return;
      }
      const mainDisp = win && !win.isDestroyed()
        ? screen.getDisplayMatching(win.getBounds())
        : screen.getPrimaryDisplay();
      const popDisp = screen.getDisplayMatching(popoutWin.getBounds());
      popoutOnSecondary = Boolean(mainDisp && popDisp && popDisp.id !== mainDisp.id);
    } catch {
      popoutOnSecondary = false;
    }
  }

  function clampWindowToDisplays(targetWin, fallback, displays) {
    if (!targetWin || targetWin.isDestroyed() || !Array.isArray(displays) || !displays.length) return false;
    try {
      const isMax = typeof targetWin.isMaximized === 'function' && targetWin.isMaximized();
      const isFull = typeof targetWin.isFullScreen === 'function' && targetWin.isFullScreen();
      const isMin = typeof targetWin.isMinimized === 'function' && targetWin.isMinimized();
      if (isFull || isMin) return false;

      const cur = typeof targetWin.getNormalBounds === 'function'
        ? targetWin.getNormalBounds()
        : targetWin.getBounds();
      const next = validateWindowBounds({ ...cur, maximized: isMax }, displays, fallback);

      // Keep bounds fully inside the matched display workArea if a resize left an edge clipped
      let clampedX = next.x;
      let clampedY = next.y;
      try {
        const matched = screen.getDisplayMatching(next);
        const wa = matched && matched.workArea;
        if (wa && wa.width > 0 && wa.height > 0) {
          if (clampedX < wa.x) clampedX = wa.x;
          if (clampedY < wa.y) clampedY = wa.y;
          if (clampedX + next.width > wa.x + wa.width) {
            clampedX = Math.max(wa.x, wa.x + wa.width - next.width);
          }
          if (clampedY + next.height > wa.y + wa.height) {
            clampedY = Math.max(wa.y, wa.y + wa.height - next.height);
          }
        }
      } catch {}

      if (isMax) {
        const disp = screen.getDisplayMatching(cur);
        const overlapExists = displays.some((d) => disp && d.id === disp.id);
        if (!overlapExists) {
          if (typeof targetWin.unmaximize === 'function') targetWin.unmaximize();
          targetWin.setBounds({ x: clampedX, y: clampedY, width: next.width, height: next.height });
          return true;
        }
        return false;
      }

      if (cur.x !== clampedX || cur.y !== clampedY || cur.width !== next.width || cur.height !== next.height) {
        targetWin.setBounds({ x: clampedX, y: clampedY, width: next.width, height: next.height });
        return true;
      }
    } catch {}
    return false;
  }

  function handleDisplayTopologyChange() {
    const displays = getNormalizedDisplays();
    if (!displays.length) return;
    if (win && !win.isDestroyed()) {
      clampWindowToDisplays(win, { width: 1440, height: 860 }, displays);
      applyDisplayFrameRate(win);
    }
    if (popoutWin && !popoutWin.isDestroyed()) {
      clampWindowToDisplays(popoutWin, { width: 1080, height: 740 }, displays);
      applyDisplayFrameRate(popoutWin);
    }
    updatePopoutSecondaryFlag(displays);
    emitPopoutStatus();
  }

  const onDisplayRemoved = () => handleDisplayTopologyChange();
  const onDisplayMetricsChanged = (_event, _display, changedMetrics) => {
    if (
      Array.isArray(changedMetrics) &&
      changedMetrics.length > 0 &&
      !changedMetrics.some((m) => m === 'bounds' || m === 'workArea' || m === 'scaleFactor' || m === 'displayFrequency')
    ) {
      return;
    }
    handleDisplayTopologyChange();
  };

  function registerDisplayListeners() {
    if (displayListenersRegistered || !screen || typeof screen.on !== 'function') return;
    screen.on('display-removed', onDisplayRemoved);
    screen.on('display-metrics-changed', onDisplayMetricsChanged);
    displayListenersRegistered = true;
  }

  function cleanupDisplayListeners() {
    if (!displayListenersRegistered || !screen || typeof screen.removeListener !== 'function') return;
    try {
      screen.removeListener('display-removed', onDisplayRemoved);
      screen.removeListener('display-metrics-changed', onDisplayMetricsChanged);
    } catch {}
    displayListenersRegistered = false;
  }

  function getPopoutState() {
    let displayCount = 1;
    try {
      const displays = screen.getAllDisplays();
      if (Array.isArray(displays) && displays.length > 0) {
        displayCount = displays.length;
      }
    } catch {}
    const open = Boolean(popoutWin && !popoutWin.isDestroyed());
    return {
      open,
      displayCount,
      onSecondaryDisplay: open ? Boolean(popoutOnSecondary) : false,
    };
  }

  function emitPopoutStatus() {
    const status = getPopoutState();
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('sonora:popout-status', status);
      } catch {}
    }
    return status;
  }

  function cleanupWindowListeners(targetWin) {
    if (!targetWin) return;
    try {
      if (
        typeof targetWin.isDestroyed === 'function' &&
        !targetWin.isDestroyed() &&
        targetWin.webContents &&
        typeof targetWin.webContents.isDestroyed === 'function' &&
        !targetWin.webContents.isDestroyed()
      ) {
        targetWin.webContents.removeAllListeners();
      }
    } catch {}
    try {
      if (typeof targetWin.removeAllListeners === 'function') {
        targetWin.removeAllListeners();
      }
    } catch {}
  }

  function closePopoutDeckWindow({ emit = true, forceDestroy = false } = {}) {
    const ref = popoutWin;
    popoutWin = null;
    popoutOnSecondary = false;
    if (ref) {
      cleanupWindowListeners(ref);
      try {
        if (typeof ref.isDestroyed === 'function' && !ref.isDestroyed()) {
          if (forceDestroy && typeof ref.destroy === 'function') {
            ref.destroy();
          } else if (typeof ref.close === 'function') {
            ref.close();
          }
        }
      } catch {
        try {
          if (typeof ref.isDestroyed === 'function' && !ref.isDestroyed() && typeof ref.destroy === 'function') {
            ref.destroy();
          }
        } catch {}
      }
    }
    if (!emit) {
      return { open: false, displayCount: 0, onSecondaryDisplay: false };
    }
    return emitPopoutStatus();
  }

  function openPopoutDeckWindow(opts = {}) {
    if (popoutWin && !popoutWin.isDestroyed()) {
      if (popoutWin.isMinimized()) popoutWin.restore();
      applyDisplayFrameRate(popoutWin);
      popoutWin.show();
      popoutWin.focus();
      return emitPopoutStatus();
    }

    const displays = getNormalizedDisplays();
    const mainDisp = win && !win.isDestroyed()
      ? screen.getDisplayMatching(win.getBounds())
      : screen.getPrimaryDisplay();
    const secondaryDisp = displays.find((d) => mainDisp && d.id !== mainDisp.id) || null;
    const targetDisp = secondaryDisp || mainDisp || displays[0];
    popoutOnSecondary = Boolean(secondaryDisp && targetDisp && targetDisp.id === secondaryDisp.id);

    const reqW = Number.isFinite(opts?.width) && opts.width >= 520 ? Math.round(opts.width) : 1080;
    const reqH = Number.isFinite(opts?.height) && opts.height >= 420 ? Math.round(opts.height) : 740;
    const wa = targetDisp && targetDisp.workArea ? targetDisp.workArea : null;
    const desired = wa
      ? {
          x: Math.round(wa.x + (wa.width - Math.min(reqW, wa.width)) / 2),
          y: Math.round(wa.y + (wa.height - Math.min(reqH, wa.height)) / 2),
          width: Math.min(reqW, wa.width),
          height: Math.min(reqH, wa.height),
        }
      : null;
    const bounds = validateWindowBounds(
      desired,
      targetDisp ? [targetDisp] : displays,
      { width: reqW, height: reqH }
    );

    const deckWin = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      minWidth: 640,
      minHeight: 420,
      backgroundColor: '#07090d',
      darkTheme: true,
      show: false,
      autoHideMenuBar: true,
      title: 'Sonora — Mastering & Soundfield Control Deck',
      icon: loadAppIcon(),
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
      titleBarOverlay: process.platform === 'win32'
        ? {
            color: titleBarOverlayTheme.color,
            symbolColor: titleBarOverlayTheme.symbolColor,
            height: POPOUT_TITLEBAR_HEIGHT,
          }
        : false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });
    popoutWin = deckWin;

    deckWin.setMenuBarVisibility(false);
    deckWin.loadURL('app://local/renderer/index.html?popout=console');

    deckWin.once('ready-to-show', () => {
      if (!deckWin || deckWin.isDestroyed()) return;
      applyDisplayFrameRate(deckWin, targetDisp);
      applyTitleBarOverlay(deckWin, POPOUT_TITLEBAR_HEIGHT);
      deckWin.show();
      deckWin.focus();
      emitPopoutStatus();
      try {
        deckWin.webContents.send('sonora:smtc-update', smtcBridge.getState());
      } catch {}
    });

    deckWin.webContents.on('before-input-event', (e, input) => {
      if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
        if (!deckWin.isDestroyed() && deckWin.webContents && !deckWin.webContents.isDestroyed()) {
          deckWin.webContents.toggleDevTools();
        }
        e.preventDefault();
      }
    });

    deckWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    if (resilienceManager) {
      resilienceManager.attachWebContentsRecovery(deckWin, { allowReload: false });
    }
    deckWin.webContents.on('render-process-gone', () => {
      if (popoutWin === deckWin) {
        closePopoutDeckWindow({ emit: !isQuitting, forceDestroy: true });
      }
    });

    deckWin.on('closed', () => {
      cleanupWindowListeners(deckWin);
      if (popoutWin === deckWin) {
        popoutWin = null;
        popoutOnSecondary = false;
      }
      if (!isQuitting) emitPopoutStatus();
    });

    return emitPopoutStatus();
  }

  function createWindow() {
    const saved = readWindowState();
    const bounds = validateWindowBounds(saved, getNormalizedDisplays(), { width: 1440, height: 860 });

    win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      minWidth: 520,
      minHeight: 148,
      backgroundColor: '#07090d',
      darkTheme: true,
      show: false,
      autoHideMenuBar: true,
      title: 'Sonora — Audio Spectrum Studio',
      icon: loadAppIcon(),
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
      titleBarOverlay: process.platform === 'win32'
        ? {
            color: titleBarOverlayTheme.color,
            symbolColor: titleBarOverlayTheme.symbolColor,
            height: titleBarOverlayMainHeight,
          }
        : false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    win.setMenuBarVisibility(false);
    if (bounds.maximized) win.maximize();
    win.loadURL('app://local/renderer/index.html');

    win.once('ready-to-show', () => {
      if (!win || win.isDestroyed()) return;
      applyDisplayFrameRate(win);
      applyTitleBarOverlay(win, titleBarOverlayMainHeight);
      win.show();
      tray?._rebuildMenu?.();
      emitVisibilityState();
      smtcBridge.start();
      try {
        win.webContents.send('sonora:smtc-update', smtcBridge.getState());
      } catch {}
    });

    win.on('resize', scheduleSave);
    win.on('move', scheduleSave);
    win.on('minimize', () => {
      tray?._rebuildMenu?.();
      emitVisibilityState({ minimized: true, pauseVisuals: true });
    });
    win.on('restore', () => {
      hiddenToTray = false;
      tray?._rebuildMenu?.();
      emitVisibilityState({ hiddenToTray: false, minimized: false, visible: true, pauseVisuals: false });
    });
    win.on('hide', () => {
      tray?._rebuildMenu?.();
      emitVisibilityState({ visible: false, pauseVisuals: true });
    });
    win.on('show', () => {
      hiddenToTray = false;
      const minimized = win.isMinimized();
      tray?._rebuildMenu?.();
      emitVisibilityState({ hiddenToTray: false, visible: true, minimized, pauseVisuals: minimized });
    });
    win.on('close', (e) => {
      saveWindowState();
      if (closeToTray && !isQuitting && tray) {
        e.preventDefault();
        hideToTray();
      }
    });
    win.on('closed', () => {
      const ref = win;
      win = null;
      cleanupWindowListeners(ref);
      closePopoutDeckWindow({ emit: false, forceDestroy: isQuitting });
    });

    win.webContents.on('before-input-event', (e, input) => {
      if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
        win.webContents.toggleDevTools();
        e.preventDefault();
      }
    });

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    if (resilienceManager) {
      resilienceManager.attachWebContentsRecovery(win, { allowReload: true });
    } else {
      win.webContents.on('render-process-gone', () => {
        audioManager.restoreWinAudioSync();
      });
    }
  }

  function registerProtocolHandler() {
    protocol.handle('app', async (request) => {
      const url = new URL(request.url);
      let rel;
      try {
        rel = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '');
      } catch {
        return new Response('bad request', { status: 400 });
      }
      if (!rel) rel = 'renderer/index.html';

      let file = resolveSafeUnder(APP_ROOT, rel);
      if (!file) {
        return new Response('forbidden', { status: 403 });
      }

      if (!isExistingFile(file)) {
        if (rel.startsWith('node_modules/')) {
          const fallback = resolveSafeUnder(
            path.join(PACKAGE_ROOT, 'node_modules'),
            rel.slice('node_modules/'.length)
          );
          if (isExistingFile(fallback)) file = fallback;
        } else if (rel === 'sonora-standalone.html') {
          const resourcesCandidate = process.resourcesPath
            ? resolveSafeUnder(process.resourcesPath, rel)
            : null;
          if (isExistingFile(resourcesCandidate)) {
            file = resourcesCandidate;
          } else {
            const packageCandidate = resolveSafeUnder(PACKAGE_ROOT, rel);
            if (isExistingFile(packageCandidate)) file = packageCandidate;
          }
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
  }

  function registerIpcHandlers() {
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
      const wantNative = Boolean(opts.useSystemPicker);
      if (wantNative !== captureNativePicker) {
        installDisplayMediaHandler(wantNative);
      }
      return { sourceId: captureTargetId, useSystemPicker: captureNativePicker };
    });

    ipcMain.handle('list-audio-outputs', async () => audioManager.listOutputs());
    ipcMain.handle('get-dsp-bridge-status', async () => audioManager.getStatus());

    ipcMain.handle('start-dsp-bridge', async () => {
      const res = await audioManager.startBridge();
      if (typeof res?.bridgeActive === 'boolean') {
        trayDspState.bridgeActive = res.bridgeActive;
        tray?._rebuildMenu?.();
      }
      return res;
    });

    ipcMain.handle('stop-dsp-bridge', async (_e, opts = {}) => {
      const restoreId = typeof opts?.restoreId === 'string' ? opts.restoreId : '';
      const res = await audioManager.stopBridge(restoreId);
      trayDspState.bridgeActive = false;
      tray?._rebuildMenu?.();
      return res;
    });

    ipcMain.handle('recover-dsp-bridge', async () => {
      const res = await audioManager.recoverBridge();
      trayDspState.bridgeActive = false;
      tray?._rebuildMenu?.();
      return res;
    });

    ipcMain.handle('restore-speakers-now', async () => {
      const res = await audioManager.stopBridge();
      trayDspState.bridgeActive = false;
      tray?._rebuildMenu?.();
      return res;
    });

    ipcMain.handle('install-dsp-driver', async () => audioManager.installDriver());

    ipcMain.on('sonora:dsp-state', (_e, snapshot) => {
      if (!snapshot || typeof snapshot !== 'object') return;
      if (typeof snapshot.dryBypass === 'boolean') {
        trayDspState.dryBypass = snapshot.dryBypass;
      }
      if (typeof snapshot.soundfieldMode === 'string' && SOUNDFIELD_MODE_IDS.has(snapshot.soundfieldMode)) {
        trayDspState.soundfieldMode = snapshot.soundfieldMode;
      }
      if (typeof snapshot.bridgeActive === 'boolean') {
        trayDspState.bridgeActive = snapshot.bridgeActive;
      }
      tray?._rebuildMenu?.();
    });

    ipcMain.handle('sonora:get-visibility-state', () => getVisibilityState());
    ipcMain.handle('sonora:get-power-state', () => (
      resilienceManager
        ? resilienceManager.getState()
        : {
            started: false,
            suspended: false,
            lockScreen: false,
            pauseVisuals: false,
            muteTransients: false,
            gpuResetCount: 0,
            renderCrashCount: 0,
            lastEvent: 'init',
            lastEventAt: 0,
            lastBridgeRecovered: false,
            lastGpuReset: null,
            lastRenderCrash: null,
          }
    ));
    ipcMain.handle('sonora:minimize-to-tray', () => hideToTray());
    ipcMain.handle('sonora:set-close-to-tray', (_e, enabled) => setCloseToTrayPref(enabled));
    ipcMain.handle('sonora:get-close-to-tray', () => closeToTray);

    ipcMain.handle('sonora:get-smtc', () => smtcBridge.getState());
    ipcMain.handle('sonora:set-smtc-mock', (_e, payload) => smtcBridge.setMockMedia(payload));

    ipcMain.handle('sonora:get-system-diagnostics', async () => {
      let bridgeStatus = null;
      try {
        bridgeStatus = await audioManager.getStatus();
      } catch {
        bridgeStatus = null;
      }
      let smtcState = null;
      try {
        smtcState = smtcBridge.getState();
      } catch {
        smtcState = null;
      }
      return {
        appVersion: typeof app.getVersion === 'function' ? app.getVersion() : '0.0.0',
        electronVersion: process.versions.electron || '',
        chromeVersion: process.versions.chrome || '',
        nodeVersion: process.versions.node || '',
        platform: process.platform,
        arch: process.arch,
        bridgeStatus,
        smtcState,
      };
    });

    ipcMain.handle('sonora:open-popout-deck', (_e, opts = {}) => openPopoutDeckWindow(opts));
    ipcMain.handle('sonora:close-popout-deck', () => closePopoutDeckWindow());
    ipcMain.handle('sonora:get-popout-state', () => getPopoutState());
    ipcMain.on('sonora:popout-message', (event, msg) => {
      const sender = event && event.sender;
      if (!sender) return;
      if (win && !win.isDestroyed() && sender === win.webContents) {
        if (popoutWin && !popoutWin.isDestroyed()) {
          try {
            popoutWin.webContents.send('sonora:popout-message', msg);
          } catch {}
        }
      } else if (popoutWin && !popoutWin.isDestroyed() && sender === popoutWin.webContents) {
        if (win && !win.isDestroyed()) {
          try {
            win.webContents.send('sonora:popout-message', msg);
          } catch {}
        }
      }
    });

    ipcMain.handle('sonora:set-titlebar-overlay', (_e, colors = {}) => {
      if (process.platform !== 'win32') {
        return false;
      }
      let hasChange = false;
      if (typeof colors?.color === 'string' && colors.color.trim()) {
        titleBarOverlayTheme.color = colors.color.trim();
        hasChange = true;
      }
      if (typeof colors?.symbolColor === 'string' && colors.symbolColor.trim()) {
        titleBarOverlayTheme.symbolColor = colors.symbolColor.trim();
        hasChange = true;
      }
      if (Number.isFinite(colors?.height)) {
        titleBarOverlayMainHeight = Math.min(96, Math.max(24, Math.round(colors.height)));
        hasChange = true;
      }
      if (!hasChange) return false;
      let updated = false;
      if (win && !win.isDestroyed()) {
        updated = applyTitleBarOverlay(win, titleBarOverlayMainHeight) || updated;
      }
      if (popoutWin && !popoutWin.isDestroyed()) {
        updated = applyTitleBarOverlay(popoutWin, POPOUT_TITLEBAR_HEIGHT) || updated;
      }
      return updated;
    });

    ipcMain.handle('always-on-top', (_e, value) => {
      if (!win || win.isDestroyed()) return false;
      const next = typeof value === 'boolean' ? value : !win.isAlwaysOnTop();
      win.setAlwaysOnTop(next);
      return next;
    });

    ipcMain.handle('is-always-on-top', () => (win && !win.isDestroyed() ? win.isAlwaysOnTop() : false));

    ipcMain.handle('toggle-fullscreen', () => {
      if (!win || win.isDestroyed()) return false;
      win.setFullScreen(!win.isFullScreen());
      return win.isFullScreen();
    });

    ipcMain.handle('set-mini', (_e, on) => {
      if (!win || win.isDestroyed()) return false;
      if (on && !miniState) {
        const b = win.getBounds();
        miniState = { bounds: b, pin: win.isAlwaysOnTop() };
        const area = screen.getDisplayMatching(b).workArea;
        const width = 560;
        const height = 156;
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
      return Boolean(on);
    });

    ipcMain.handle('set-ghost-mode', (_e, on) => setGhost(on));

    ipcMain.handle('set-opacity', (_e, alpha) => {
      if (!win || win.isDestroyed()) return 1;
      const clamped = Math.min(1, Math.max(0.25, Number(alpha) || 1));
      win.setOpacity(clamped);
      return clamped;
    });

    ipcMain.handle('keep-awake', (_e, on) => {
      try {
        if (on && awakeId === null) awakeId = powerSaveBlocker.start('prevent-display-sleep');
        if (!on && awakeId !== null) {
          powerSaveBlocker.stop(awakeId);
          awakeId = null;
        }
      } catch {}
      return awakeId !== null;
    });

    ipcMain.handle('screenshot', async (_e, dataUrl) => {
      if (!win || win.isDestroyed()) return { saved: false };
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
      if (!win || win.isDestroyed()) return { saved: false };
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

    ipcMain.handle('quit', () => {
      isQuitting = true;
      app.quit();
      return true;
    });

    ipcMain.handle('set-login', (_e, on) => {
      app.setLoginItemSettings({ openAtLogin: Boolean(on), path: process.execPath });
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
        uncappedFps: Boolean(prefs.uncappedFps),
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
      prefs.uncappedFps = Boolean(on);
      writeEnginePrefs(prefs);
      if (relaunch) {
        isQuitting = true;
        audioManager.restoreWinAudioSync();
        app.relaunch();
        app.exit(0);
      }
      return { uncappedFps: prefs.uncappedFps, activeUncapped: bootUncappedFps };
    });
  }

  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.exit(0);
  } else {
    app.on('second-instance', (_event, argv) => {
      if (Array.isArray(argv) && argv.includes('--restore-audio')) {
        audioManager.restoreWinAudioSync({ force: true });
        trayDspState.bridgeActive = false;
        tray?._rebuildMenu?.();
        return;
      }
      if (win && !win.isDestroyed()) {
        hiddenToTray = false;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        tray?._rebuildMenu?.();
        emitVisibilityState({ hiddenToTray: false, minimized: false, visible: true, pauseVisuals: false });
      }
    });

    app.whenReady().then(() => {
      audioManager.recoverOnStartup().catch(() => {});

      registerProtocolHandler();

      session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMS.has(permission));
      session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
        callback(ALLOWED_PERMS.has(permission));
      });
      if (typeof session.defaultSession.setDevicePermissionHandler === 'function') {
        session.defaultSession.setDevicePermissionHandler(() => true);
      }

      installDisplayMediaHandler(false);
      registerIpcHandlers();

      resilienceManager = createSessionResilienceManager({
        powerMonitor,
        app,
        audioManager,
        getMainWindow: () => win,
        getPopoutWindow: () => popoutWin,
        emitVisibilityState,
        onBridgeRecovered: () => {
          trayDspState.bridgeActive = false;
          tray?._rebuildMenu?.();
        },
        logger: console,
      });
      resilienceManager.start();

      Menu.setApplicationMenu(null);
      createWindow();
      registerDisplayListeners();
      createTray();
      smtcBridge.start();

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
      audioManager.restoreWinAudioSync();
      app.quit();
    });

    app.on('before-quit', () => {
      isQuitting = true;
      resilienceManager?.stop();
      cleanupDisplayListeners();
      audioManager.restoreWinAudioSync();
      smtcBridge.stop();
      closePopoutDeckWindow({ emit: false, forceDestroy: true });
      globalShortcut.unregisterAll();
      if (awakeId !== null && powerSaveBlocker.isStarted(awakeId)) {
        powerSaveBlocker.stop(awakeId);
      }
    });

    app.on('will-quit', () => {
      isQuitting = true;
      resilienceManager?.stop();
      cleanupDisplayListeners();
      closePopoutDeckWindow({ emit: false, forceDestroy: true });
    });

    process.on('SIGINT', () => {
      isQuitting = true;
      resilienceManager?.stop();
      cleanupDisplayListeners();
      closePopoutDeckWindow({ emit: false, forceDestroy: true });
      audioManager.restoreWinAudioSync();
      smtcBridge.stop();
      process.exit(0);
    });

    process.on('SIGTERM', () => {
      isQuitting = true;
      resilienceManager?.stop();
      cleanupDisplayListeners();
      closePopoutDeckWindow({ emit: false, forceDestroy: true });
      audioManager.restoreWinAudioSync();
      smtcBridge.stop();
      process.exit(0);
    });

    process.on('uncaughtException', (err) => {
      console.error('Sonora uncaught exception:', err);
      isQuitting = true;
      audioManager.restoreWinAudioSync();
      process.exit(1);
    });
  }
}
