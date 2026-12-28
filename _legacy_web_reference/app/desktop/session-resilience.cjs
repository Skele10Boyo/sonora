'use strict';

const CRASH_WINDOW_MS = 60_000;
const MAX_RELOADS_PER_WINDOW = 3;

function createSessionResilienceManager({
  powerMonitor = null,
  app = null,
  audioManager = null,
  getMainWindow = () => null,
  getPopoutWindow = () => null,
  emitVisibilityState = null,
  onBridgeRecovered = null,
  logger = null,
} = {}) {
  const state = {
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
  };

  const attachedWebContents = new WeakSet();
  const crashHistory = new WeakMap();
  const webContentsDetachFns = new Set();

  let listenersAttached = false;

  function safeLog(level, message, meta) {
    if (!logger || typeof logger[level] !== 'function') return;
    try {
      if (meta !== undefined) logger[level](message, meta);
      else logger[level](message);
    } catch {}
  }

  function cloneState() {
    return {
      ...state,
      lastGpuReset: state.lastGpuReset ? { ...state.lastGpuReset } : null,
      lastRenderCrash: state.lastRenderCrash ? { ...state.lastRenderCrash } : null,
    };
  }

  function isAliveWindow(targetWin) {
    try {
      return Boolean(
        targetWin &&
        typeof targetWin.isDestroyed === 'function' &&
        !targetWin.isDestroyed() &&
        targetWin.webContents &&
        typeof targetWin.webContents.isDestroyed === 'function' &&
        !targetWin.webContents.isDestroyed() &&
        typeof targetWin.webContents.send === 'function'
      );
    } catch {
      return false;
    }
  }

  function collectTargetWindows() {
    const targets = [];
    let mainWin = null;
    let popout = null;
    try {
      mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
    } catch {}
    try {
      popout = typeof getPopoutWindow === 'function' ? getPopoutWindow() : null;
    } catch {}
    if (isAliveWindow(mainWin)) targets.push(mainWin);
    if (isAliveWindow(popout) && popout !== mainWin) targets.push(popout);
    return targets;
  }

  function broadcast(channel, payload) {
    const targets = collectTargetWindows();
    for (const targetWin of targets) {
      try {
        targetWin.webContents.send(channel, payload);
      } catch (err) {
        safeLog('warn', `Failed to emit ${channel}`, err);
      }
    }
  }

  function notifyVisibility(overrides) {
    if (typeof emitVisibilityState !== 'function') return;
    try {
      emitVisibilityState(overrides);
    } catch (err) {
      safeLog('warn', 'Failed to emit visibility state override', err);
    }
  }

  function notifyBridgeRecovered(info) {
    if (typeof onBridgeRecovered !== 'function') return;
    try {
      onBridgeRecovered(info);
    } catch (err) {
      safeLog('warn', 'onBridgeRecovered callback threw', err);
    }
  }

  function safeRestoreAudioSync() {
    if (!audioManager || typeof audioManager.restoreWinAudioSync !== 'function') return false;
    try {
      return Boolean(audioManager.restoreWinAudioSync());
    } catch (err) {
      safeLog('warn', 'restoreWinAudioSync failed', err);
      return false;
    }
  }

  function handleSuspend() {
    state.suspended = true;
    state.pauseVisuals = true;
    state.muteTransients = true;
    state.lastEvent = 'suspend';
    state.lastEventAt = Date.now();

    notifyVisibility({
      pauseVisuals: true,
      suspended: true,
      lockScreen: state.lockScreen,
    });

    const payload = {
      ...cloneState(),
      reason: 'suspend',
      suspended: true,
      lockScreen: state.lockScreen,
      pauseVisuals: true,
      muteTransients: true,
      resumeAudioContext: false,
      reapplySinkId: false,
      restoreWebGl: false,
      bridgeRecovered: false,
    };
    broadcast('sonora:power-state', payload);
    return payload;
  }

  async function handleResume() {
    state.suspended = false;
    state.lockScreen = false;
    state.pauseVisuals = false;
    state.muteTransients = false;
    state.lastEvent = 'resume';
    state.lastEventAt = Date.now();

    let bridgeRecovered = false;
    let bridgeStatus = null;

    if (audioManager) {
      if (typeof audioManager.getStatus === 'function') {
        try {
          bridgeStatus = await audioManager.getStatus();
        } catch (err) {
          safeLog('warn', 'audioManager.getStatus failed on resume', err);
          bridgeStatus = null;
        }
      }

      const unsupported = Boolean(bridgeStatus && bridgeStatus.platformUnsupported);
      if (!unsupported) {
        const defaultName = String(
          bridgeStatus?.currentDefaultName || bridgeStatus?.defaultOutputName || ''
        ).toLowerCase();
        const strandedOnVirtual = Boolean(
          defaultName && (
            defaultName.includes('cable input') ||
            defaultName.includes('voicemeeter')
          )
        );
        const physicalMissing = Boolean(
          bridgeStatus &&
          bridgeStatus.bridgeActive &&
          Array.isArray(bridgeStatus.physicalOutputs) &&
          bridgeStatus.physicalOutputs.length === 0
        );
        const needsRecovery = Boolean(
          !bridgeStatus ||
          bridgeStatus.ok === false ||
          bridgeStatus.stranded === true ||
          bridgeStatus.needsRecovery === true ||
          bridgeStatus.sentinelActive === true ||
          physicalMissing ||
          (strandedOnVirtual && !bridgeStatus.bridgeActive)
        );

        // Always allow sentinel-gated recoverOnStartup() when not on an active healthy bridge,
        // and fall back to synchronous endpoint restoration if physical speakers vanished during sleep.
        if (typeof audioManager.recoverOnStartup === 'function' && (needsRecovery || !bridgeStatus?.bridgeActive)) {
          try {
            const recovery = await audioManager.recoverOnStartup();
            if (recovery && (recovery.recovered === true || recovery.restored === true)) {
              bridgeRecovered = true;
            }
          } catch (err) {
            safeLog('warn', 'audioManager.recoverOnStartup failed on resume', err);
          }
        }

        if (physicalMissing && !bridgeRecovered) {
          bridgeRecovered = safeRestoreAudioSync();
        }
      }
    }

    state.lastBridgeRecovered = bridgeRecovered;
    if (bridgeRecovered) {
      notifyBridgeRecovered({ reason: 'resume', status: bridgeStatus, recovered: true });
    }

    notifyVisibility({
      pauseVisuals: false,
      suspended: false,
      lockScreen: false,
    });

    const payload = {
      ...cloneState(),
      reason: 'resume',
      suspended: false,
      lockScreen: false,
      pauseVisuals: false,
      muteTransients: false,
      resumeAudioContext: true,
      reapplySinkId: true,
      restoreWebGl: true,
      bridgeRecovered,
      bridgeStatus,
    };
    broadcast('sonora:power-state', payload);
    return payload;
  }

  function handleLockScreen() {
    state.lockScreen = true;
    state.pauseVisuals = true;
    state.lastEvent = 'lock-screen';
    state.lastEventAt = Date.now();

    notifyVisibility({
      pauseVisuals: true,
      lockScreen: true,
      suspended: state.suspended,
    });

    const payload = {
      ...cloneState(),
      reason: 'lock-screen',
      suspended: state.suspended,
      lockScreen: true,
      pauseVisuals: true,
      muteTransients: state.muteTransients,
      resumeAudioContext: false,
      reapplySinkId: false,
      restoreWebGl: false,
      bridgeRecovered: false,
    };
    broadcast('sonora:power-state', payload);
    return payload;
  }

  function handleUnlockScreen() {
    state.lockScreen = false;
    state.pauseVisuals = state.suspended;
    state.lastEvent = 'unlock-screen';
    state.lastEventAt = Date.now();

    const active = !state.suspended;
    notifyVisibility({
      pauseVisuals: state.pauseVisuals,
      lockScreen: false,
      suspended: state.suspended,
    });

    const payload = {
      ...cloneState(),
      reason: 'unlock-screen',
      suspended: state.suspended,
      lockScreen: false,
      pauseVisuals: state.pauseVisuals,
      muteTransients: state.muteTransients,
      resumeAudioContext: active,
      reapplySinkId: active,
      restoreWebGl: active,
      bridgeRecovered: false,
    };
    broadcast('sonora:power-state', payload);
    return payload;
  }

  function handleGpuProcessGone(details = {}) {
    if (!details || details.type !== 'GPU') return null;

    state.gpuResetCount += 1;
    const reason = typeof details.reason === 'string' && details.reason ? details.reason : 'unknown';
    const exitCode = Number.isFinite(details.exitCode) ? details.exitCode : -1;
    const bridgeRestored = safeRestoreAudioSync();
    const at = Date.now();

    state.lastEvent = 'gpu-process-gone';
    state.lastEventAt = at;
    state.lastBridgeRecovered = bridgeRestored;
    state.lastGpuReset = {
      reason,
      exitCode,
      gpuResetCount: state.gpuResetCount,
      bridgeRestored,
      at,
    };

    if (bridgeRestored) {
      notifyBridgeRecovered({ reason: 'gpu-process-gone', gpuResetCount: state.gpuResetCount });
    }

    const payload = {
      reason,
      exitCode,
      gpuResetCount: state.gpuResetCount,
      restoreWebGl: true,
      bridgeRestored,
    };
    broadcast('sonora:gpu-process-reset', payload);
    return payload;
  }

  function attachWebContentsRecovery(targetWin, options = {}) {
    const wc = targetWin && targetWin.webContents;
    if (!wc || typeof wc.on !== 'function') {
      return () => {};
    }
    if (attachedWebContents.has(wc)) {
      return () => {};
    }
    attachedWebContents.add(wc);

    const allowReload = options.allowReload !== false;

    const onRenderProcessGone = (_event, details = {}) => {
      const now = Date.now();
      const reason = typeof details?.reason === 'string' && details.reason ? details.reason : 'unknown';
      const exitCode = Number.isFinite(details?.exitCode) ? details.exitCode : -1;
      const bridgeRestored = safeRestoreAudioSync();

      if (bridgeRestored) {
        state.lastBridgeRecovered = true;
        notifyBridgeRecovered({ reason: 'render-process-gone', details });
      }

      const prev = crashHistory.get(wc) || [];
      const recent = prev.filter((ts) => now - ts < CRASH_WINDOW_MS);
      recent.push(now);
      crashHistory.set(wc, recent);

      state.renderCrashCount += 1;
      state.lastEvent = 'render-process-gone';
      state.lastEventAt = now;

      let reloaded = false;
      const unexpectedCrash = reason !== 'clean-exit' && reason !== 'killed';
      if (allowReload && unexpectedCrash && recent.length <= MAX_RELOADS_PER_WINDOW) {
        try {
          const winAlive = typeof targetWin.isDestroyed !== 'function' || !targetWin.isDestroyed();
          const wcAlive = typeof wc.isDestroyed !== 'function' || !wc.isDestroyed();
          if (winAlive && wcAlive && typeof wc.reload === 'function') {
            wc.reload();
            reloaded = true;
          }
        } catch (err) {
          safeLog('warn', 'Bounded renderer reload failed', err);
        }
      }

      state.lastRenderCrash = {
        reason,
        exitCode,
        renderCrashCount: state.renderCrashCount,
        recentCrashes: recent.length,
        reloaded,
        bridgeRestored,
        at: now,
      };
      safeLog('warn', 'Renderer process gone', state.lastRenderCrash);
    };

    wc.on('render-process-gone', onRenderProcessGone);

    let detached = false;
    const detach = () => {
      if (detached) return;
      detached = true;
      attachedWebContents.delete(wc);
      webContentsDetachFns.delete(detach);
      try {
        if (typeof wc.removeListener === 'function') {
          wc.removeListener('render-process-gone', onRenderProcessGone);
        } else if (typeof wc.off === 'function') {
          wc.off('render-process-gone', onRenderProcessGone);
        }
      } catch {}
    };

    webContentsDetachFns.add(detach);
    return detach;
  }

  const onSuspend = () => {
    handleSuspend();
  };
  const onResume = () => {
    handleResume().catch((err) => safeLog('warn', 'Unhandled resume error', err));
  };
  const onLockScreen = () => {
    handleLockScreen();
  };
  const onUnlockScreen = () => {
    handleUnlockScreen();
  };
  const onChildProcessGone = (_event, details) => {
    handleGpuProcessGone(details);
  };

  function addListenerSafe(emitter, event, handler) {
    if (!emitter || typeof emitter.on !== 'function') return false;
    try {
      emitter.on(event, handler);
      return true;
    } catch {
      return false;
    }
  }

  function removeListenerSafe(emitter, event, handler) {
    if (!emitter) return;
    try {
      if (typeof emitter.removeListener === 'function') {
        emitter.removeListener(event, handler);
      } else if (typeof emitter.off === 'function') {
        emitter.off(event, handler);
      }
    } catch {}
  }

  function start() {
    if (listenersAttached) return false;
    state.started = true;
    listenersAttached = true;

    addListenerSafe(powerMonitor, 'suspend', onSuspend);
    addListenerSafe(powerMonitor, 'resume', onResume);
    addListenerSafe(powerMonitor, 'lock-screen', onLockScreen);
    addListenerSafe(powerMonitor, 'unlock-screen', onUnlockScreen);
    addListenerSafe(app, 'child-process-gone', onChildProcessGone);
    return true;
  }

  function stop() {
    state.started = false;
    if (listenersAttached) {
      listenersAttached = false;
      removeListenerSafe(powerMonitor, 'suspend', onSuspend);
      removeListenerSafe(powerMonitor, 'resume', onResume);
      removeListenerSafe(powerMonitor, 'lock-screen', onLockScreen);
      removeListenerSafe(powerMonitor, 'unlock-screen', onUnlockScreen);
      removeListenerSafe(app, 'child-process-gone', onChildProcessGone);
    }
    for (const detach of Array.from(webContentsDetachFns)) {
      detach();
    }
  }

  function getState() {
    return cloneState();
  }

  return {
    start,
    stop,
    getState,
    attachWebContentsRecovery,
    handleSuspend,
    handleResume,
    handleLockScreen,
    handleUnlockScreen,
    handleGpuProcessGone,
  };
}

module.exports = {
  createSessionResilienceManager,
  CRASH_WINDOW_MS,
  MAX_RELOADS_PER_WINDOW,
};
