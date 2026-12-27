'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const api = Object.freeze({
  isDesktopApp: true,
  isElectron: true,
  platform: process.platform,
  appId: 'com.sonora.audiostudio',

  listAudioOutputs: () => ipcRenderer.invoke('list-audio-outputs'),
  getDspBridgeStatus: () => ipcRenderer.invoke('get-dsp-bridge-status'),
  startDspBridge: (opts) => ipcRenderer.invoke('start-dsp-bridge', opts),
  stopDspBridge: (opts) => ipcRenderer.invoke('stop-dsp-bridge', opts),
  recoverDspBridge: () => ipcRenderer.invoke('recover-dsp-bridge'),
  restoreSpeakersNow: () => ipcRenderer.invoke('restore-speakers-now'),
  installDspDriver: () => ipcRenderer.invoke('install-dsp-driver'),
  listCaptureSources: () => ipcRenderer.invoke('list-capture-sources'),
  setCaptureTarget: (opts) => ipcRenderer.invoke('set-capture-target', opts),

  notifyDspState: (snapshot) => ipcRenderer.send('sonora:dsp-state', snapshot),
  onTrayDspCommand: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const h = (_e, cmd) => cb(cmd);
    ipcRenderer.on('sonora:tray-dsp-command', h);
    return () => ipcRenderer.removeListener('sonora:tray-dsp-command', h);
  },
  onTrayCommand: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const h = (_e, cmd) => cb(cmd);
    ipcRenderer.on('tray-command', h);
    return () => ipcRenderer.removeListener('tray-command', h);
  },
  onVisibilityState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const h = (_e, st) => cb(st);
    ipcRenderer.on('sonora:visibility-state', h);
    return () => ipcRenderer.removeListener('sonora:visibility-state', h);
  },
  getVisibilityState: () => ipcRenderer.invoke('sonora:get-visibility-state'),
  minimizeToTray: () => ipcRenderer.invoke('sonora:minimize-to-tray'),
  setCloseToTray: (enabled) => ipcRenderer.invoke('sonora:set-close-to-tray', enabled),
  getCloseToTray: () => ipcRenderer.invoke('sonora:get-close-to-tray'),
  setTitleBarOverlayColors: (colors) => ipcRenderer.invoke('sonora:set-titlebar-overlay', colors),

  toggleAlwaysOnTop: (value) => ipcRenderer.invoke('always-on-top', value),
  isAlwaysOnTop: () => ipcRenderer.invoke('is-always-on-top'),
  toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  setMini: (on) => ipcRenderer.invoke('set-mini', on),
  setGhostMode: (on) => ipcRenderer.invoke('set-ghost-mode', on),
  setOpacity: (alpha) => ipcRenderer.invoke('set-opacity', alpha),
  keepAwake: (on) => ipcRenderer.invoke('keep-awake', on),
  setLogin: (on) => ipcRenderer.invoke('set-login', on),
  getLogin: () => ipcRenderer.invoke('get-login'),
  getDisplayInfo: () => ipcRenderer.invoke('get-display-info'),
  setFrameRate: (fps) => ipcRenderer.invoke('set-frame-rate', fps),
  setUncappedFps: (on, relaunch = false) => ipcRenderer.invoke('set-uncapped-fps', on, relaunch),
  screenshot: (dataUrl) => ipcRenderer.invoke('screenshot', dataUrl),
  saveVideo: (buffer, filename) => ipcRenderer.invoke('save-video', buffer, filename),
  quit: () => ipcRenderer.invoke('quit'),
});

contextBridge.exposeInMainWorld('sonoraDesktop', api);
contextBridge.exposeInMainWorld('desktop', api);
