// Sonora — Dual-Stage 32:9 Split Cockpit Controller
// Hosts a secondary 2D hardware/lab deck canvas alongside the primary stage with pointer-captured
// divider resizing (50%–75%), keyboard adjustment (±2%), double-click reset, and hit-region forwarding.

export const DEFAULT_SPLIT_RATIO = 0.64;
export const MIN_SPLIT_RATIO = 0.50;
export const MAX_SPLIT_RATIO = 0.75;

const SPLIT_KEYBOARD_STEP = 0.02;

export const COMPANION_DECK_OPTIONS = Object.freeze([
  Object.freeze({ id: 'hw-sony-909es-stack', canvasMode: 'hw-sony-909es-stack', label: 'Sony 909ES / SEQ-333ES Stack' }),
  Object.freeze({ id: 'hw-sony-str-d2020', canvasMode: 'hw-str-d2020', label: 'Sony STR-D2020 Receiver' }),
  Object.freeze({ id: 'hw-ta-e2000', canvasMode: 'hw-e2000', label: 'Sony TA-E2000ESD Preamp' }),
  Object.freeze({ id: 'car-alpine-7909-jubilee', canvasMode: 'car-alpine-7909-jubilee', label: 'Alpine 7909 Jubilee' }),
  Object.freeze({ id: 'spec-rtsa-dpx', canvasMode: 'spec-rtsa-dpx', label: 'Tektronix RSA5126B DPX' }),
  Object.freeze({ id: 'spec-mastering-rta64', canvasMode: 'spec-mastering-rta64', label: '64-Band Mastering RTA' }),
  Object.freeze({ id: 'lab-r128-radar', canvasMode: 'lab-r128-radar', label: 'EBU R128 Loudness Radar' }),
  Object.freeze({ id: 'lab-transfer-coherence', canvasMode: 'lab-transfer-coherence', label: 'Transfer & Coherence Lab' }),
]);

export function clampSplitRatio(ratio) {
  const n = Number(ratio);
  if (!Number.isFinite(n)) return DEFAULT_SPLIT_RATIO;
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, n));
}

function isHardwareMode(mode) {
  return typeof mode === 'string' && (mode.startsWith('hw-') || mode.startsWith('sony-'));
}

function isCarMode(mode) {
  return typeof mode === 'string' && mode.startsWith('car-');
}

function isLabR128Mode(mode) {
  return typeof mode === 'string' && mode.startsWith('lab-r128');
}

function isSpecMode(mode) {
  return typeof mode === 'string' && mode.startsWith('spec-');
}

function isProQMode(mode) {
  return mode === 'proq' || mode === 'lab-transfer-coherence';
}

function safeRect(el) {
  const rect = el?.getBoundingClientRect?.();
  if (!rect) return { left: 0, top: 0, width: 0, height: 0 };
  return {
    left: Number.isFinite(rect.left) ? rect.left : 0,
    top: Number.isFinite(rect.top) ? rect.top : 0,
    width: Number.isFinite(rect.width) ? rect.width : 0,
    height: Number.isFinite(rect.height) ? rect.height : 0,
  };
}

export class SplitCockpitController {
  constructor({
    stageRowEl = null,
    primaryStageEl = null,
    dividerEl = null,
    companionPaneEl = null,
    companionCanvasEl = null,
    companionSelectEl = null,
    createCanvasEngine = null,
    resolvePresetById = null,
    onAction = null,
    onPrimaryResize = null,
    onStateChange = null,
  } = {}) {
    this.stageRowEl = stageRowEl;
    this.primaryStageEl = primaryStageEl;
    this.dividerEl = dividerEl;
    this.companionPaneEl = companionPaneEl;
    this.companionCanvasEl = companionCanvasEl;
    this.companionSelectEl = companionSelectEl;

    this._createCanvasEngine = typeof createCanvasEngine === 'function' ? createCanvasEngine : null;
    this._resolvePresetById = typeof resolvePresetById === 'function' ? resolvePresetById : null;
    this._onAction = typeof onAction === 'function' ? onAction : null;
    this._onPrimaryResize = typeof onPrimaryResize === 'function' ? onPrimaryResize : null;
    this._onStateChange = typeof onStateChange === 'function' ? onStateChange : null;

    this.enabled = false;
    this.splitRatio = DEFAULT_SPLIT_RATIO;
    this.companionPresetId = COMPANION_DECK_OPTIONS[0].id;
    this.companionEngine = null;

    this._dspState = null;
    this._smtcMeta = null;
    this._isLight = false;
    this._themeId = '';
    this._showControls = true;
    this._disposed = false;
    this._draggingDivider = false;
    this._dividerPointerId = null;
    this._canvasPointerId = null;

    this._forwardAction = (action, param) => {
      if (this._disposed) return;
      this._onAction?.(action, param);
    };

    this._onSelectChange = (e) => {
      const nextId = e?.target?.value;
      if (nextId) this.setCompanionPreset(nextId);
    };

    this._onDividerPointerDown = (e) => {
      if (!this.enabled || this._disposed) return;
      this._draggingDivider = true;
      this._dividerPointerId = e?.pointerId ?? null;
      if (this._dividerPointerId !== null) {
        try {
          this.dividerEl?.setPointerCapture?.(this._dividerPointerId);
        } catch {}
      }
      this.stageRowEl?.classList?.add?.('split-cockpit-dragging');
      this._applyDividerClientX(e?.clientX);
      e?.preventDefault?.();
    };

    this._onDividerPointerMove = (e) => {
      if (!this._draggingDivider || !this.enabled || this._disposed) return;
      if (this._dividerPointerId !== null && e?.pointerId !== undefined && e.pointerId !== this._dividerPointerId) {
        return;
      }
      this._applyDividerClientX(e?.clientX);
    };

    this._onDividerPointerUp = (e) => {
      if (!this._draggingDivider) return;
      if (this._dividerPointerId !== null && e?.pointerId !== undefined && e.pointerId !== this._dividerPointerId) {
        return;
      }
      if (this._dividerPointerId !== null) {
        try {
          this.dividerEl?.releasePointerCapture?.(this._dividerPointerId);
        } catch {}
      }
      this._draggingDivider = false;
      this._dividerPointerId = null;
      this.stageRowEl?.classList?.remove?.('split-cockpit-dragging');
    };

    this._onDividerKeyDown = (e) => {
      if (!this.enabled || this._disposed) return;
      if (e?.key === 'ArrowLeft') {
        e.preventDefault?.();
        this.setSplitRatio(this.splitRatio - SPLIT_KEYBOARD_STEP);
      } else if (e?.key === 'ArrowRight') {
        e.preventDefault?.();
        this.setSplitRatio(this.splitRatio + SPLIT_KEYBOARD_STEP);
      }
    };

    this._onDividerDoubleClick = (e) => {
      if (!this.enabled || this._disposed) return;
      e?.preventDefault?.();
      this.setSplitRatio(DEFAULT_SPLIT_RATIO);
    };

    this._onCanvasPointerDown = (e) => {
      if (!this.enabled || this._disposed || !this.companionEngine) return;
      const { px, py } = this._mapCanvasPointer(e);
      const handled = this._dispatchPointerDown(px, py, Boolean(e?.shiftKey));
      if (handled) {
        this._canvasPointerId = e?.pointerId ?? null;
        if (this._canvasPointerId !== null) {
          try {
            this.companionCanvasEl?.setPointerCapture?.(this._canvasPointerId);
          } catch {}
        }
        e?.stopPropagation?.();
      }
    };

    this._onCanvasPointerMove = (e) => {
      if (!this.enabled || this._disposed || !this.companionEngine) return;
      const { px, py } = this._mapCanvasPointer(e);
      this._dispatchPointerMove(px, py);
    };

    this._onCanvasPointerUp = (e) => {
      if (this._canvasPointerId !== null && (e?.pointerId === undefined || e.pointerId === this._canvasPointerId)) {
        try {
          this.companionCanvasEl?.releasePointerCapture?.(this._canvasPointerId);
        } catch {}
        this._canvasPointerId = null;
      }
      if (!this.companionEngine) return;
      this._dispatchPointerUp();
    };

    this._populateSelect();
    this._bindEvents();
    this._applyLayout({ notifyResize: false });
  }

  _populateSelect() {
    const sel = this.companionSelectEl;
    if (!sel) return;
    if (Array.isArray(sel.options) ? sel.options.length === 0 : (!sel.children || sel.children.length === 0)) {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof sel.appendChild === 'function') {
        for (let i = 0; i < COMPANION_DECK_OPTIONS.length; i++) {
          const opt = COMPANION_DECK_OPTIONS[i];
          const el = document.createElement('option');
          el.value = opt.id;
          el.textContent = opt.label;
          sel.appendChild(el);
        }
      }
    }
    sel.value = this.companionPresetId;
  }

  _bindEvents() {
    this.companionSelectEl?.addEventListener?.('change', this._onSelectChange);

    this.dividerEl?.addEventListener?.('pointerdown', this._onDividerPointerDown);
    this.dividerEl?.addEventListener?.('pointermove', this._onDividerPointerMove);
    this.dividerEl?.addEventListener?.('pointerup', this._onDividerPointerUp);
    this.dividerEl?.addEventListener?.('pointercancel', this._onDividerPointerUp);
    this.dividerEl?.addEventListener?.('keydown', this._onDividerKeyDown);
    this.dividerEl?.addEventListener?.('dblclick', this._onDividerDoubleClick);

    this.companionCanvasEl?.addEventListener?.('pointerdown', this._onCanvasPointerDown);
    this.companionCanvasEl?.addEventListener?.('pointermove', this._onCanvasPointerMove);
    this.companionCanvasEl?.addEventListener?.('pointerup', this._onCanvasPointerUp);
    this.companionCanvasEl?.addEventListener?.('pointercancel', this._onCanvasPointerUp);
  }

  _unbindEvents() {
    this.companionSelectEl?.removeEventListener?.('change', this._onSelectChange);

    this.dividerEl?.removeEventListener?.('pointerdown', this._onDividerPointerDown);
    this.dividerEl?.removeEventListener?.('pointermove', this._onDividerPointerMove);
    this.dividerEl?.removeEventListener?.('pointerup', this._onDividerPointerUp);
    this.dividerEl?.removeEventListener?.('pointercancel', this._onDividerPointerUp);
    this.dividerEl?.removeEventListener?.('keydown', this._onDividerKeyDown);
    this.dividerEl?.removeEventListener?.('dblclick', this._onDividerDoubleClick);

    this.companionCanvasEl?.removeEventListener?.('pointerdown', this._onCanvasPointerDown);
    this.companionCanvasEl?.removeEventListener?.('pointermove', this._onCanvasPointerMove);
    this.companionCanvasEl?.removeEventListener?.('pointerup', this._onCanvasPointerUp);
    this.companionCanvasEl?.removeEventListener?.('pointercancel', this._onCanvasPointerUp);
  }

  _resolveOption(presetId) {
    const requested = String(presetId || '');
    const builtIn = COMPANION_DECK_OPTIONS.find((opt) => opt.id === requested || opt.canvasMode === requested);
    if (builtIn) return builtIn;
    if (this._resolvePresetById && requested) {
      const ext = this._resolvePresetById(requested);
      if (ext && ext.canvasMode) {
        return {
          id: String(ext.id || requested),
          canvasMode: String(ext.canvasMode),
          label: String(ext.label || ext.name || ext.id || requested),
        };
      }
    }
    return COMPANION_DECK_OPTIONS[0];
  }

  _bindCompanionActions(engine, active = true) {
    if (!engine) return;
    const fn = active ? this._forwardAction : null;
    engine.onAction = fn;
    if (engine.sony) engine.sony.onAction = fn;
    if (engine.heritageDecks) engine.heritageDecks.onAction = fn;
    if (engine.car) engine.car.onAction = fn;
    if (engine.labR128) engine.labR128.onAction = fn;
    if (engine.labSpec) engine.labSpec.onAction = fn;
    if (engine.meq) engine.meq.onAction = fn;
  }

  _ensureCompanionEngine() {
    if (this.companionEngine) return this.companionEngine;
    if (!this._createCanvasEngine || !this.companionCanvasEl) return null;
    const engine = this._createCanvasEngine(this.companionCanvasEl);
    if (!engine) return null;
    this.companionEngine = engine;
    this._bindCompanionActions(engine, true);
    engine.setTheme?.(this._isLight, this._themeId);
    engine.setShowControls?.(this._showControls);
    if (this._dspState !== null) this._applyDspState(engine, this._dspState);
    if (this._smtcMeta !== null) this._applySmtcMeta(engine, this._smtcMeta);
    return engine;
  }

  _applyDspState(engine, dspState) {
    if (!engine) return;
    if (typeof engine.setDeckDspState === 'function') {
      engine.setDeckDspState(dspState);
      return;
    }
    engine.sony?.setDspState?.(dspState);
    engine.heritageDecks?.setDspState?.(dspState);
    engine.car?.setDspState?.(dspState);
    engine.labR128?.setDspState?.(dspState);
  }

  _applySmtcMeta(engine, meta) {
    if (!engine) return;
    if (typeof engine.setDeckSmtcMeta === 'function') {
      engine.setDeckSmtcMeta(meta);
      return;
    }
    engine.heritageDecks?.setSmtcMeta?.(meta);
  }

  _suspendAndShrinkCompanion() {
    if (this.companionEngine) {
      this.companionEngine.suspend?.();
      this.companionEngine.releaseCaches?.();
    }
    if (this.companionCanvasEl) {
      this.companionCanvasEl.width = 1;
      this.companionCanvasEl.height = 1;
    }
  }

  _applyDividerClientX(clientX) {
    const rowRect = safeRect(this.stageRowEl);
    if (rowRect.width <= 0 || !Number.isFinite(Number(clientX))) return;
    const rawRatio = (Number(clientX) - rowRect.left) / rowRect.width;
    this.setSplitRatio(rawRatio);
  }

  _applyLayout({ notifyResize = true } = {}) {
    const pct = (this.splitRatio * 100).toFixed(2);
    const compPct = (100 - this.splitRatio * 100).toFixed(2);

    this.stageRowEl?.classList?.toggle?.('split-cockpit-active', this.enabled);
    if (this.enabled) {
      this.stageRowEl?.style?.setProperty?.('--split-primary-pct', `${pct}%`);
    } else {
      this.stageRowEl?.style?.removeProperty?.('--split-primary-pct');
    }

    if (this.primaryStageEl?.style) {
      this.primaryStageEl.style.flexBasis = this.enabled ? `${pct}%` : '';
    }
    if (this.companionPaneEl) {
      this.companionPaneEl.hidden = !this.enabled;
      this.companionPaneEl.classList?.toggle?.('hidden', !this.enabled);
      this.companionPaneEl.setAttribute?.('aria-hidden', String(!this.enabled));
      if (this.companionPaneEl.style) {
        this.companionPaneEl.style.flexBasis = this.enabled ? `${compPct}%` : '';
      }
    }
    if (this.dividerEl) {
      this.dividerEl.hidden = !this.enabled;
      this.dividerEl.classList?.toggle?.('hidden', !this.enabled);
      this.dividerEl.setAttribute?.('aria-valuenow', String(Math.round(this.splitRatio * 100)));
      this.dividerEl.setAttribute?.('aria-valuemin', String(Math.round(MIN_SPLIT_RATIO * 100)));
      this.dividerEl.setAttribute?.('aria-valuemax', String(Math.round(MAX_SPLIT_RATIO * 100)));
    }

    if (notifyResize) {
      this._onPrimaryResize?.();
    }
  }

  _mapCanvasPointer(e) {
    const rect = safeRect(this.companionCanvasEl);
    const cx = Number.isFinite(Number(e?.clientX)) ? Number(e.clientX) : rect.left;
    const cy = Number.isFinite(Number(e?.clientY)) ? Number(e.clientY) : rect.top;
    return {
      px: cx - rect.left,
      py: cy - rect.top,
    };
  }

  _activeCanvasMode() {
    if (this.companionEngine?.mode) return String(this.companionEngine.mode);
    return this._resolveOption(this.companionPresetId).canvasMode;
  }

  _dispatchPointerDown(px, py, shiftKey) {
    const engine = this.companionEngine;
    if (!engine) return false;
    const mode = this._activeCanvasMode();

    if (isHardwareMode(mode) && typeof engine.handleDeckPointerDown === 'function') {
      return Boolean(engine.handleDeckPointerDown(px, py));
    }
    if (isCarMode(mode) && typeof engine.car?.handlePointerDown === 'function') {
      return Boolean(engine.car.handlePointerDown(px, py));
    }
    if (isLabR128Mode(mode) && typeof engine.labR128?.handlePointerDown === 'function') {
      return Boolean(engine.labR128.handlePointerDown(px, py));
    }
    if (isSpecMode(mode) && typeof engine.handleSpecPointerDown === 'function') {
      return Boolean(engine.handleSpecPointerDown(px, py));
    }
    if (isProQMode(mode) && typeof engine.handleProQPointerDown === 'function') {
      return Boolean(engine.handleProQPointerDown(px, py, shiftKey));
    }

    if (typeof engine.handleDeckPointerDown === 'function' && engine.handleDeckPointerDown(px, py)) return true;
    if (typeof engine.car?.handlePointerDown === 'function' && engine.car.handlePointerDown(px, py)) return true;
    if (typeof engine.labR128?.handlePointerDown === 'function' && engine.labR128.handlePointerDown(px, py)) return true;
    if (typeof engine.handleSpecPointerDown === 'function' && engine.handleSpecPointerDown(px, py)) return true;
    if (typeof engine.handleProQPointerDown === 'function' && engine.handleProQPointerDown(px, py, shiftKey)) return true;
    return false;
  }

  _dispatchPointerMove(px, py) {
    const engine = this.companionEngine;
    if (!engine) return false;
    const mode = this._activeCanvasMode();

    if (isHardwareMode(mode) && typeof engine.handleDeckPointerMove === 'function') {
      return Boolean(engine.handleDeckPointerMove(px, py));
    }
    if (isCarMode(mode) && typeof engine.car?.handlePointerMove === 'function') {
      return Boolean(engine.car.handlePointerMove(px, py));
    }
    if (isLabR128Mode(mode) && typeof engine.labR128?.handlePointerMove === 'function') {
      return Boolean(engine.labR128.handlePointerMove(px, py));
    }
    if (isSpecMode(mode) && typeof engine.handleSpecPointerMove === 'function') {
      return Boolean(engine.handleSpecPointerMove(px, py));
    }
    if (isProQMode(mode) && typeof engine.handleProQPointerMove === 'function') {
      return Boolean(engine.handleProQPointerMove(px, py));
    }
    return false;
  }

  _dispatchPointerUp() {
    const engine = this.companionEngine;
    if (!engine) return;
    engine.handleDeckPointerUp?.();
    engine.car?.handlePointerUp?.();
    engine.labR128?.handlePointerUp?.();
    engine.handleProQPointerUp?.();
  }

  _emitState() {
    if (this._disposed) return;
    this._onStateChange?.(this.getState());
  }

  setEnabled(on) {
    if (this._disposed) return this.getState();
    const next = Boolean(on);
    if (next === this.enabled) {
      if (!next) this._suspendAndShrinkCompanion();
      return this.getState();
    }
    this.enabled = next;
    if (this.enabled) {
      this._applyLayout({ notifyResize: true });
      const engine = this._ensureCompanionEngine();
      const opt = this._resolveOption(this.companionPresetId);
      if (engine) {
        if (typeof engine.resume === 'function') engine.resume(opt.canvasMode);
        else engine.setMode?.(opt.canvasMode);
        engine.resize?.();
      }
    } else {
      this._draggingDivider = false;
      this._dividerPointerId = null;
      this._canvasPointerId = null;
      this.stageRowEl?.classList?.remove?.('split-cockpit-dragging');
      this._suspendAndShrinkCompanion();
      this._applyLayout({ notifyResize: true });
    }
    this._emitState();
    return this.getState();
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  setSplitRatio(ratio) {
    if (this._disposed) return this.splitRatio;
    const clamped = clampSplitRatio(ratio);
    const changed = Math.abs(clamped - this.splitRatio) > 1e-6;
    this.splitRatio = clamped;
    this._applyLayout({ notifyResize: this.enabled && changed });
    if (this.enabled) this.resize();
    if (changed) this._emitState();
    return this.splitRatio;
  }

  setCompanionPreset(presetId) {
    if (this._disposed) return this.companionPresetId;
    const opt = this._resolveOption(presetId);
    const changed = opt.id !== this.companionPresetId;
    this.companionPresetId = opt.id;
    if (this.companionSelectEl) {
      this.companionSelectEl.value = opt.id;
    }
    if (this.enabled) {
      const engine = this._ensureCompanionEngine();
      if (engine) {
        if (typeof engine.resume === 'function') engine.resume(opt.canvasMode);
        else engine.setMode?.(opt.canvasMode);
        engine.resize?.();
      }
    }
    if (changed) this._emitState();
    return this.companionPresetId;
  }

  getState() {
    const opt = this._resolveOption(this.companionPresetId);
    return {
      enabled: this.enabled,
      splitRatio: this.splitRatio,
      companionPresetId: opt.id,
      companionCanvasMode: opt.canvasMode,
      companionLabel: opt.label,
    };
  }

  resize() {
    if (!this.enabled || this._disposed || !this.companionEngine) return;
    this.companionEngine.resize?.();
  }

  render(audioData, nowSec, dt) {
    if (!this.enabled || this._disposed || !this.companionEngine || !audioData) return;
    this.companionEngine.render?.(audioData, nowSec, dt);
  }

  setDspState(dspState) {
    this._dspState = dspState || null;
    if (this.companionEngine) {
      this._applyDspState(this.companionEngine, this._dspState);
    }
  }

  setSmtcMeta(meta) {
    this._smtcMeta = meta || null;
    if (this.companionEngine) {
      this._applySmtcMeta(this.companionEngine, this._smtcMeta);
    }
  }

  setTheme(isLight, themeId = '') {
    this._isLight = Boolean(isLight);
    this._themeId = String(themeId || '');
    this.companionEngine?.setTheme?.(this._isLight, this._themeId);
  }

  setShowControls(on) {
    this._showControls = on !== false;
    this.companionEngine?.setShowControls?.(this._showControls);
  }

  getCompanionEngine() {
    return this.companionEngine;
  }

  getCompanionHitRegions() {
    if (!this.enabled || this._disposed || !this.companionEngine) return [];
    const engine = this.companionEngine;
    const mode = this._activeCanvasMode();
    let raw = [];

    if (isHardwareMode(mode)) {
      raw = engine.getActiveDeckHitRegionsCss?.()
        || (engine.isHeritageDeckMode?.(mode)
          ? engine.heritageDecks?.getHitRegionsCss?.()
          : engine.sony?.getHitRegionsCss?.())
        || [];
    } else if (isCarMode(mode)) {
      raw = engine.car?.getHitRegionsCss?.() || [];
    } else if (isLabR128Mode(mode)) {
      raw = engine.labR128?.getHitRegionsCss?.() || [];
    } else if (typeof engine.getHitRegionsCss === 'function') {
      raw = engine.getHitRegionsCss() || [];
    } else if (typeof engine.getActiveDeckHitRegionsCss === 'function') {
      raw = engine.getActiveDeckHitRegionsCss() || [];
    }

    if (!Array.isArray(raw) || raw.length === 0) return [];
    const rect = safeRect(this.companionCanvasEl);
    const out = new Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i] || {};
      const cssX = Number.isFinite(Number(r.cssX)) ? Number(r.cssX) : 0;
      const cssY = Number.isFinite(Number(r.cssY)) ? Number(r.cssY) : 0;
      const cssW = Number.isFinite(Number(r.cssW)) ? Number(r.cssW) : 0;
      const cssH = Number.isFinite(Number(r.cssH)) ? Number(r.cssH) : 0;
      out[i] = {
        action: r.action,
        param: r.param,
        label: r.label || '',
        cssX,
        cssY,
        cssW,
        cssH,
        viewportX: rect.left + cssX,
        viewportY: rect.top + cssY,
        viewportW: cssW,
        viewportH: cssH,
      };
    }
    return out;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._unbindEvents();
    this._draggingDivider = false;
    this._dividerPointerId = null;
    this._canvasPointerId = null;
    this.enabled = false;
    this.stageRowEl?.classList?.remove?.('split-cockpit-dragging');
    this._suspendAndShrinkCompanion();
    if (this.companionEngine) {
      this._bindCompanionActions(this.companionEngine, false);
      this.companionEngine.dispose?.();
      this.companionEngine = null;
    }
    this._applyLayout({ notifyResize: false });
    this._onAction = null;
    this._onPrimaryResize = null;
    this._onStateChange = null;
  }
}
