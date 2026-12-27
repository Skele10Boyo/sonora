// Sonora — Canonical Keyboard & Mouse Shortcut Registry
// Single source of truth powering the `?` Studio Controls & Shortcuts overlay and preventing collisions.

import { SONORA_STORAGE_KEYS } from './storage-keys.js';

export const SHORTCUT_CATEGORIES = Object.freeze([
  'Navigation',
  'Views & Overlays',
  'DSP, Soundfield & EQ',
  'Visuals, Capture & Monitors',
]);

export const KEYBOARD_SHORTCUT_REGISTRY = Object.freeze([
  // Navigation
  Object.freeze({
    id: 'nav-prev-bracket',
    combo: '[ / ArrowLeft',
    keys: Object.freeze(['[', 'ArrowLeft']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Navigation',
    label: 'Previous Visual',
    desc: 'Step backward through the active preset pool',
  }),
  Object.freeze({
    id: 'nav-next-bracket',
    combo: '] / ArrowRight',
    keys: Object.freeze([']', 'ArrowRight']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Navigation',
    label: 'Next Visual',
    desc: 'Step forward through the active preset pool',
  }),
  Object.freeze({
    id: 'nav-random',
    combo: 'Shift+R',
    keys: Object.freeze(['r']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Navigation',
    label: 'Randomize Visual',
    desc: 'Jump to a random visual from the active pool',
  }),
  Object.freeze({
    id: 'nav-drift',
    combo: 'D',
    keys: Object.freeze(['d']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Navigation',
    label: 'Toggle Auto-Drift',
    desc: 'Start or pause automatic visual slideshow rotation',
  }),
  Object.freeze({
    id: 'nav-quick-slots',
    combo: '1–9',
    keys: Object.freeze(['1', '2', '3', '4', '5', '6', '7', '8', '9']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Navigation',
    label: 'Quick Preset Slots 1–9',
    desc: 'Jump directly to presets 1 through 9',
  }),
  Object.freeze({
    id: 'nav-studio-scenes',
    combo: 'Alt+1–8',
    keys: Object.freeze(['1', '2', '3', '4', '5', '6', '7', '8']),
    shift: false,
    ctrlOrMeta: false,
    alt: true,
    context: 'global',
    category: 'Navigation',
    label: 'Studio Showcase Scenes 1–8',
    desc: 'Recall saved studio scenes (preset, EQ, Soundfield, AutoEQ, rig & tint)',
  }),

  // Views & Overlays
  Object.freeze({
    id: 'view-gallery-v',
    combo: 'V',
    keys: Object.freeze(['v']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Visuals Gallery',
    desc: 'Open or close the Visuals Atlas preset browser',
  }),
  Object.freeze({
    id: 'view-gallery-g',
    combo: 'G',
    keys: Object.freeze(['g']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Visuals Gallery (Alias)',
    desc: 'Alias for V — open or close the Visuals Atlas browser',
  }),
  Object.freeze({
    id: 'view-worlds',
    combo: 'W',
    keys: Object.freeze(['w']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: '3D Worlds',
    desc: 'Jump straight to 3D Worlds & Cinema 3D HDR environments',
  }),
  Object.freeze({
    id: 'view-search',
    combo: '/',
    keys: Object.freeze(['/']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Quick Search',
    desc: 'Focus gallery search when open, or launch Spotlight',
  }),
  Object.freeze({
    id: 'view-spotlight',
    combo: 'Ctrl+K',
    keys: Object.freeze(['k']),
    shift: false,
    ctrlOrMeta: true,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Spotlight Palette',
    desc: 'Toggle instant Spotlight command & preset launcher',
  }),
  Object.freeze({
    id: 'view-help',
    combo: '?',
    keys: Object.freeze(['?']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Studio Controls & Shortcuts',
    desc: 'Open or close this keyboard & mouse reference',
  }),
  Object.freeze({
    id: 'view-esc',
    combo: 'Esc',
    keys: Object.freeze(['Escape']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'modal',
    category: 'Views & Overlays',
    label: 'Close Overlays',
    desc: 'Close active drawers, popovers, or modal dialogs',
  }),
  Object.freeze({
    id: 'view-settings',
    combo: 'I / ,',
    keys: Object.freeze(['i', ',']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Studio Settings',
    desc: 'Toggle Studio Settings, Audio DSP & MIDI drawer',
  }),
  Object.freeze({
    id: 'view-layout',
    combo: 'U',
    keys: Object.freeze(['u']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Cycle Layout',
    desc: 'Cycle Studio / Console / Meters / Minimal workspace',
  }),
  Object.freeze({
    id: 'view-minimal',
    combo: 'M',
    keys: Object.freeze(['m']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Minimal Stage',
    desc: 'Toggle distraction-free minimal stage mode',
  }),
  Object.freeze({
    id: 'view-fullscreen',
    combo: 'F',
    keys: Object.freeze(['f']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Fullscreen',
    desc: 'Toggle browser or desktop fullscreen mode',
  }),
  Object.freeze({
    id: 'view-ontop',
    combo: 'T',
    keys: Object.freeze(['t']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Always on Top',
    desc: 'Pin desktop window above other applications',
  }),

  // DSP, Soundfield & EQ
  Object.freeze({
    id: 'dsp-soundfield',
    combo: 'Shift+C',
    keys: Object.freeze(['c']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Sony Soundfield Console',
    desc: 'Cycle Direct / Hall / Opera / Church / Jazz / Stadium / Studio & open Soundfield Console',
  }),
  Object.freeze({
    id: 'dsp-eq-rack',
    combo: 'Shift+E',
    keys: Object.freeze(['e']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Parametric EQ & Mastering Rack',
    desc: 'Toggle the 10-band ISO Graphic EQ, 4-band Parametric & Mastering console',
  }),
  Object.freeze({
    id: 'dsp-eq-overlay',
    combo: 'E',
    keys: Object.freeze(['e']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Cycle EQ Line Overlay',
    desc: 'Cycle unified stage EQ curve overlay styles',
  }),
  Object.freeze({
    id: 'dsp-ab-dry',
    combo: 'A',
    keys: Object.freeze(['a']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'A/B Dry Bypass',
    desc: 'Instant click-free unity dry vs processed DSP compare',
  }),
  Object.freeze({
    id: 'dsp-panic-bypass',
    combo: 'Shift+B',
    keys: Object.freeze(['b']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Panic Bypass / Source Direct',
    desc: 'Instant reset of Soundfield, EQ, DBFB, DSEE, Dynamics & FX to dry Source Direct',
  }),
  Object.freeze({
    id: 'dsp-dbfb',
    combo: 'B',
    keys: Object.freeze(['b']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'DBFB Bass Boost',
    desc: 'Toggle clean linear dynamic low-shelf contour (+6.0 dB max)',
  }),
  Object.freeze({
    id: 'dsp-source-hub',
    combo: 'Q',
    keys: Object.freeze(['q']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Audio Input Hub',
    desc: 'Open Audio Input, Capture & Virtual DSP Bridge hub',
  }),
  Object.freeze({
    id: 'dsp-deck-controls',
    combo: 'H',
    keys: Object.freeze(['h']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Toggle Deck Faceplate Controls',
    desc: 'Show or hide interactive hardware faceplate switches',
  }),
  Object.freeze({
    id: 'dsp-play-pause',
    combo: 'Space',
    keys: Object.freeze([' ']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Play / Pause',
    desc: 'Play or pause local audio, test signal, or live capture',
  }),
  Object.freeze({
    id: 'dsp-freeze',
    combo: 'X',
    keys: Object.freeze(['x']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'DSP, Soundfield & EQ',
    label: 'Freeze Spectrum',
    desc: 'Freeze or unfreeze the spectrum reference curve',
  }),

  // Visuals, Capture & Monitors
  Object.freeze({
    id: 'vis-color-tray',
    combo: 'C',
    keys: Object.freeze(['c']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Color Tint Tray',
    desc: 'Open or close the Stage Color Tint popover',
  }),
  Object.freeze({
    id: 'vis-theme',
    combo: 'L',
    keys: Object.freeze(['l']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Cycle Theme',
    desc: 'Cycle studio UI color themes',
  }),
  Object.freeze({
    id: 'vis-orbs',
    combo: 'O',
    keys: Object.freeze(['o']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Ambient Orbs',
    desc: 'Toggle ambient chromatic backdrop orbs',
  }),
  Object.freeze({
    id: 'vis-dynamics',
    combo: 'Shift+L',
    keys: Object.freeze(['l']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Dynamics & Stage Lighting',
    desc: 'Toggle the universal dynamics & lighting drawer',
  }),
  Object.freeze({
    id: 'vis-reset-camera',
    combo: 'R',
    keys: Object.freeze(['r']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Reset 3D Camera View',
    desc: 'Reset 3D StudioCameraRig orbit, pan, and zoom to centered home pose',
  }),
  Object.freeze({
    id: 'view-split-cockpit',
    combo: 'Shift+D',
    keys: Object.freeze(['d']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Toggle Dual-Stage Split Cockpit',
    desc: 'Pair primary stage with an interactive companion hardware deck or analyzer',
  }),
  Object.freeze({
    id: 'view-system-health',
    combo: 'Shift+I',
    keys: Object.freeze(['i']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'System & Audio Diagnostics',
    desc: 'Open read-only GPU, render profile, shader prewarm, and audio pipeline diagnostics',
  }),
  Object.freeze({
    id: 'vis-perf-hud',
    combo: 'P',
    keys: Object.freeze(['p']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Performance HUD',
    desc: 'Toggle FPS, engine, and VRAM usage HUD',
  }),
  Object.freeze({
    id: 'vis-gpu-monitor',
    combo: 'Shift+G',
    keys: Object.freeze(['g']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Live FPS / GPU Monitor',
    desc: 'Toggle compact real-time FPS / GPU timing micro-pill',
  }),
  Object.freeze({
    id: 'view-popout-console',
    combo: 'Shift+P',
    keys: Object.freeze(['p']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Pop-Out Control Deck',
    desc: 'Detach or re-dock Mastering & Soundfield Console for secondary monitor',
  }),
  Object.freeze({
    id: 'vis-snapshot',
    combo: 'S',
    keys: Object.freeze(['s']),
    shift: false,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Snapshot PNG',
    desc: 'Save a clean 1-frame chrome-hidden full-DPR PNG snapshot',
  }),
  Object.freeze({
    id: 'vis-quick-snapshot',
    combo: 'Shift+V',
    keys: Object.freeze(['v']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Quick 5K Snapshot',
    desc: 'Save a quick borderless full-DPR 5K PNG snapshot',
  }),
  Object.freeze({
    id: 'vis-record',
    combo: 'Ctrl+Shift+V',
    keys: Object.freeze(['v']),
    shift: true,
    ctrlOrMeta: true,
    alt: false,
    context: 'global',
    category: 'Visuals, Capture & Monitors',
    label: 'Record Wet A/V Loop',
    desc: 'Start or stop 60 fps wet-audio + video loop capture (continuous, 4s, or 8s)',
  }),
  Object.freeze({
    id: 'view-preset-studio',
    combo: 'Shift+A',
    keys: Object.freeze(['a']),
    shift: true,
    ctrlOrMeta: false,
    alt: false,
    context: 'global',
    category: 'Views & Overlays',
    label: 'Preset Studio & Customizer',
    desc: 'Open the public Preset Studio to customize macros, VFD themes, optical grading, GLSL shaders, and share presets',
  }),
  Object.freeze({
    id: 'vis-pin-marker',
    combo: 'Alt+Click',
    keys: Object.freeze(['MouseClick']),
    shift: false,
    ctrlOrMeta: false,
    alt: true,
    context: 'stage',
    category: 'Visuals, Capture & Monitors',
    label: 'Pin Frequency Marker',
    desc: 'Pin a frequency/dB crosshair reference on 2D spectrum',
  }),
]);

// Interactive User Hotkey Rebinding (Zero raw localStorage literals)
const REBIND_FORBIDDEN_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Tab']);
const OVERRIDE_STORAGE_KEY = SONORA_STORAGE_KEYS.SHORTCUT_OVERRIDES;

export function normalizeShortcutKeyToken(rawKey) {
  const k = String(rawKey ?? '').trim();
  if (!k) return '';
  if (k === ' ') return ' ';
  if (k.toLowerCase() === 'space' || k.toLowerCase() === 'spacebar') return ' ';
  if (k.length === 1) return k.toLowerCase();
  return k;
}

export function formatShortcutCombo(binding) {
  if (!binding || !binding.key) return '';
  const parts = [];
  if (binding.ctrlOrMeta) parts.push('Ctrl');
  if (binding.alt) parts.push('Alt');
  if (binding.shift) parts.push('Shift');
  const k = String(binding.key);
  let label = k;
  if (k === ' ') label = 'Space';
  else if (k === 'Escape') label = 'Esc';
  else if (k.length === 1) label = k.toUpperCase();
  parts.push(label);
  return parts.join('+');
}

export function isRebindableShortcut(entry) {
  if (!entry || entry.context !== 'global') return false;
  if (!Array.isArray(entry.keys) || entry.keys.length === 0) return false;
  if (entry.keys.includes('MouseClick')) return false;
  if (entry.id === 'nav-quick-slots' || entry.id === 'nav-studio-scenes') return false;
  return true;
}

export function sanitizeShortcutOverrideMap(raw) {
  const clean = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  const knownIds = new Set(KEYBOARD_SHORTCUT_REGISTRY.filter(isRebindableShortcut).map((e) => e.id));
  for (const [id, val] of Object.entries(raw)) {
    if (!knownIds.has(id)) continue;
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const key = normalizeShortcutKeyToken(val.key);
    if (!key || REBIND_FORBIDDEN_KEYS.has(key)) continue;
    clean[id] = {
      key,
      shift: Boolean(val.shift),
      ctrlOrMeta: Boolean(val.ctrlOrMeta),
      alt: Boolean(val.alt),
      combo: formatShortcutCombo({
        key,
        shift: Boolean(val.shift),
        ctrlOrMeta: Boolean(val.ctrlOrMeta),
        alt: Boolean(val.alt),
      }),
    };
  }
  return clean;
}

export function getEffectiveShortcutBinding(entry, overrides = {}) {
  if (!entry) return null;
  const ov = overrides && typeof overrides === 'object' && Object.prototype.hasOwnProperty.call(overrides, entry.id)
    ? overrides[entry.id]
    : null;
  if (ov && ov.key) {
    const key = normalizeShortcutKeyToken(ov.key);
    const shift = Boolean(ov.shift);
    const ctrlOrMeta = Boolean(ov.ctrlOrMeta);
    const alt = Boolean(ov.alt);
    return {
      key,
      keys: [key],
      shift,
      ctrlOrMeta,
      alt,
      combo: formatShortcutCombo({ key, shift, ctrlOrMeta, alt }),
      isCustom: true,
    };
  }
  return {
    key: entry.keys?.[0] ?? '',
    keys: entry.keys ? [...entry.keys] : [],
    shift: Boolean(entry.shift),
    ctrlOrMeta: Boolean(entry.ctrlOrMeta),
    alt: Boolean(entry.alt),
    combo: entry.combo || '',
    isCustom: false,
  };
}

function makeBindingTuple(key, shift, ctrlOrMeta, alt, context = 'global') {
  return `${normalizeShortcutKeyToken(key)}|shift=${Boolean(shift)}|ctrl=${Boolean(ctrlOrMeta)}|alt=${Boolean(alt)}|ctx=${context}`;
}

export function detectShortcutConflict(entryId, candidateBinding, overrides = {}) {
  if (!candidateBinding || !candidateBinding.key) {
    return { conflict: false, conflictWithId: null, conflictWithLabel: null, error: 'Missing key' };
  }
  const normKey = normalizeShortcutKeyToken(candidateBinding.key);
  if (!normKey || REBIND_FORBIDDEN_KEYS.has(normKey)) {
    return { conflict: false, conflictWithId: null, conflictWithLabel: null, error: 'Modifier keys alone cannot be bound.' };
  }
  const candTuple = makeBindingTuple(normKey, candidateBinding.shift, candidateBinding.ctrlOrMeta, candidateBinding.alt, 'global');
  for (const entry of KEYBOARD_SHORTCUT_REGISTRY) {
    if (entry.id === entryId) continue;
    if (entry.context !== 'global') continue;
    const eff = getEffectiveShortcutBinding(entry, overrides);
    if (!eff || !eff.keys.length) continue;
    for (const k of eff.keys) {
      const tuple = makeBindingTuple(k, eff.shift, eff.ctrlOrMeta, eff.alt, entry.context);
      if (tuple === candTuple) {
        return {
          conflict: true,
          conflictWithId: entry.id,
          conflictWithLabel: entry.label,
          combo: eff.combo || formatShortcutCombo(candidateBinding),
          error: null,
        };
      }
    }
  }
  return { conflict: false, conflictWithId: null, conflictWithLabel: null, error: null };
}

export function buildBindingFromKeyboardEvent(e) {
  if (!e || typeof e.key !== 'string') return null;
  if (REBIND_FORBIDDEN_KEYS.has(e.key)) return null;
  const key = normalizeShortcutKeyToken(e.key);
  if (!key) return null;
  const ctrlOrMeta = Boolean(e.ctrlKey || e.metaKey);
  const alt = Boolean(e.altKey);
  // Treat shifted punctuation like '?' / '!' cleanly as non-shift symbol unless letter/arrow/etc.
  const isShiftedPunct = e.shiftKey && key.length === 1 && !/[a-z]/i.test(key) && !ctrlOrMeta && !alt;
  const shift = isShiftedPunct ? false : Boolean(e.shiftKey);
  return {
    key,
    shift,
    ctrlOrMeta,
    alt,
    combo: formatShortcutCombo({ key, shift, ctrlOrMeta, alt }),
  };
}

export function matchShortcutEvent(e, entry, overrides = {}) {
  if (!e || !entry) return false;
  const eff = getEffectiveShortcutBinding(entry, overrides);
  if (!eff || !eff.keys.length) return false;
  const ctrlOrMeta = Boolean(e.ctrlKey || e.metaKey);
  const alt = Boolean(e.altKey);
  const evKey = normalizeShortcutKeyToken(e.key);
  const isShiftedPunct = e.shiftKey && evKey.length === 1 && !/[a-z]/i.test(evKey) && !ctrlOrMeta && !alt;
  const shift = isShiftedPunct ? false : Boolean(e.shiftKey);
  if (ctrlOrMeta !== eff.ctrlOrMeta || alt !== eff.alt || shift !== eff.shift) return false;
  for (let i = 0; i < eff.keys.length; i++) {
    if (normalizeShortcutKeyToken(eff.keys[i]) === evKey) return true;
  }
  return false;
}

export function findShortcutByEvent(e, overrides = {}, { context = 'global' } = {}) {
  for (const entry of KEYBOARD_SHORTCUT_REGISTRY) {
    if (context && entry.context !== context) continue;
    if (matchShortcutEvent(e, entry, overrides)) return entry;
  }
  return null;
}

export function loadShortcutOverrides(storage = null, storageKey = OVERRIDE_STORAGE_KEY) {
  const store = storage || (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
  if (!store || typeof store.getItem !== 'function') return {};
  try {
    const raw = store.getItem(storageKey);
    if (!raw) return {};
    return sanitizeShortcutOverrideMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveShortcutOverrides(overrides, storage = null, storageKey = OVERRIDE_STORAGE_KEY) {
  const clean = sanitizeShortcutOverrideMap(overrides);
  const store = storage || (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
  if (store && typeof store.setItem === 'function') {
    try {
      store.setItem(storageKey, JSON.stringify(clean));
    } catch {}
  }
  return clean;
}

export function resetShortcutOverrides(storage = null, storageKey = OVERRIDE_STORAGE_KEY) {
  const store = storage || (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
  if (store && typeof store.removeItem === 'function') {
    try {
      store.removeItem(storageKey);
    } catch {}
  }
  return {};
}
