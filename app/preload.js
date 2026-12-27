const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  platform: process.platform,
  listCaptureSources: () => ipcRenderer.invoke('list-capture-sources'),
  setCaptureTarget: (opts) => ipcRenderer.invoke('set-capture-target', opts),
  listAudioOutputs: () => ipcRenderer.invoke('list-audio-outputs'),
  getDspBridgeStatus: () => ipcRenderer.invoke('get-dsp-bridge-status'),
  startDspBridge: (opts) => ipcRenderer.invoke('start-dsp-bridge', opts),
  stopDspBridge: (opts) => ipcRenderer.invoke('stop-dsp-bridge', opts),
  installDspDriver: () => ipcRenderer.invoke('install-dsp-driver'),
  recoverDspBridge: () => ipcRenderer.invoke('recover-dsp-bridge'),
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
  onTrayCommand: (cb) => {
    const handler = (_e, cmd) => cb(cmd);
    ipcRenderer.on('tray-command', handler);
    return () => ipcRenderer.removeListener('tray-command', handler);
  },
  quit: () => ipcRenderer.invoke('quit'),
});
