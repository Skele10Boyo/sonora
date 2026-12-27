// Sonora — Studio Profile Schema Migration, Healing & Portable Import/Export
// Named ES exports only. All storage reads/writes go through dynamic key variables
// derived from SONORA_STORAGE_KEYS or an injected storage adapter.

import { SONORA_STORAGE_KEYS } from './storage-keys.js';

export const SCHEMA_VERSION = 7;
export const STUDIO_PROFILE_MAGIC = 'sonora-studio-profile';
export const STUDIO_PROFILE_FILE_EXT = '.sonora.json';

export const DEFAULT_WORKSPACE_PREFS = Object.freeze({
  hudAutoHideSec: 0,
  backdropDensity: 1.0,
  backdropOpacity: 1.0,
  customBallistics: Object.freeze({
    attackSpeed: 1.0,
    releaseDecay: 1.0,
    peakHoldHangMs: 120,
    transientSnapGain: 1.0,
  }),
});

const EXTRA_PROFILE_KEY_NAMES = Object.freeze({
  PROFILE_SCHEMA_VERSION: 'sonora.profileSchemaVersion',
  SHORTCUT_OVERRIDES: 'sonora.shortcutOverrides',
  DYNAMIC_EQ: 'sonora.dynamicEq',
  ROOM_EQ_PROFILE: 'sonora.roomEqProfile',
  SINK_CALIBRATIONS: 'sonora.sinkCalibrations',
  HUD_AUTO_HIDE_SEC: 'sonora.hudAutoHideSec',
  BACKDROP_DENSITY: 'sonora.backdropDensity',
  BACKDROP_OPACITY: 'sonora.backdropOpacity',
  BALLISTICS_CUSTOM: 'sonora.ballisticsCustom',
  VFD_THEME_OVERRIDES: 'sonora.vfdThemeOverrides',
  PRESET_OPTICAL_OVERRIDES: 'sonora.presetOpticalOverrides',
});

// SONORA_STORAGE_KEYS always takes precedence if a future wave promotes any extra key.
export const PROFILE_KEY_MAP = Object.freeze({
  ...EXTRA_PROFILE_KEY_NAMES,
  ...SONORA_STORAGE_KEYS,
});

const SCHEMA_VERSION_KEY = PROFILE_KEY_MAP.PROFILE_SCHEMA_VERSION;
const ALL_KNOWN_STORAGE_KEYS = new Set(Object.values(PROFILE_KEY_MAP));
const EXPORTABLE_STORAGE_KEYS = new Set(
  Object.values(PROFILE_KEY_MAP).filter((k) => k !== SCHEMA_VERSION_KEY)
);

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PROFILE_BYTES = 10 * 1024 * 1024;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_NESTING_DEPTH = 16;

const ARRAY_STORAGE_KEYS = new Set([
  PROFILE_KEY_MAP.FAVORITES,
  PROFILE_KEY_MAP.USER_PRESETS,
  PROFILE_KEY_MAP.CHAIN_SNAPSHOTS,
  PROFILE_KEY_MAP.EQ_GAINS,
  PROFILE_KEY_MAP.EQ_FREQS,
  PROFILE_KEY_MAP.EQ_QS,
  PROFILE_KEY_MAP.GRAPHIC_EQ_10,
  PROFILE_KEY_MAP.PARAMETRIC_EQ_4,
]);

const OBJECT_STORAGE_KEYS = new Set([
  PROFILE_KEY_MAP.STUDIO_STATE_V2,
  PROFILE_KEY_MAP.DYNAMICS_TUNER,
  PROFILE_KEY_MAP.GPU_CALIBRATION_V1,
  PROFILE_KEY_MAP.OVERRIDES,
  PROFILE_KEY_MAP.MIDI_MAP,
  PROFILE_KEY_MAP.BALLISTICS_CUSTOM,
]);

const WORKSPACE_DEFAULT_ENTRIES = Object.freeze([
  [PROFILE_KEY_MAP.HUD_AUTO_HIDE_SEC, DEFAULT_WORKSPACE_PREFS.hudAutoHideSec],
  [PROFILE_KEY_MAP.BACKDROP_DENSITY, DEFAULT_WORKSPACE_PREFS.backdropDensity],
  [PROFILE_KEY_MAP.BACKDROP_OPACITY, DEFAULT_WORKSPACE_PREFS.backdropOpacity],
  [PROFILE_KEY_MAP.BALLISTICS_CUSTOM, DEFAULT_WORKSPACE_PREFS.customBallistics],
]);
const WORKSPACE_DEFAULT_KEY_SET = new Set(WORKSPACE_DEFAULT_ENTRIES.map(([k]) => k));

const LEGACY_KEY_MIGRATIONS = Object.freeze([
  [PROFILE_KEY_MAP.LEGACY_DYNAMICS_TUNER, PROFILE_KEY_MAP.DYNAMICS_TUNER],
  [PROFILE_KEY_MAP.LEGACY_SONY_CONTROLS, PROFILE_KEY_MAP.DECK_CONTROLS],
]);

function resolveStorage(storage) {
  if (storage && typeof storage === 'object') return storage;
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function hasUnsafeStructure(value, depth = 0) {
  if (depth > MAX_NESTING_DEPTH) return true;
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (hasUnsafeStructure(value[i], depth + 1)) return true;
    }
    return false;
  }
  const names = Object.getOwnPropertyNames(value);
  for (let i = 0; i < names.length; i++) {
    const key = names[i];
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasUnsafeStructure(value[key], depth + 1)) return true;
  }
  return false;
}

function sanitizeCustomBallistics(raw) {
  const def = DEFAULT_WORKSPACE_PREFS.customBallistics;
  if (!isPlainObject(raw)) return null;
  return {
    attackSpeed: clampNumber(raw.attackSpeed, 0.1, 4.0, def.attackSpeed),
    releaseDecay: clampNumber(raw.releaseDecay, 0.1, 4.0, def.releaseDecay),
    peakHoldHangMs: Math.round(clampNumber(raw.peakHoldHangMs, 0, 5000, def.peakHoldHangMs)),
    transientSnapGain: clampNumber(raw.transientSnapGain, 0, 4.0, def.transientSnapGain),
  };
}

function validateAndNormalizeEntry(storageKey, value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return { valid: false, value: null };
  }
  if (hasUnsafeStructure(value)) {
    return { valid: false, value: null };
  }

  let normalized = value;
  if (storageKey === PROFILE_KEY_MAP.HUD_AUTO_HIDE_SEC) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return { valid: false, value: null };
    normalized = clampNumber(value, 0, 300, DEFAULT_WORKSPACE_PREFS.hudAutoHideSec);
  } else if (storageKey === PROFILE_KEY_MAP.BACKDROP_DENSITY) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return { valid: false, value: null };
    normalized = clampNumber(value, 0, 2.0, DEFAULT_WORKSPACE_PREFS.backdropDensity);
  } else if (storageKey === PROFILE_KEY_MAP.BACKDROP_OPACITY) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return { valid: false, value: null };
    normalized = clampNumber(value, 0, 1.0, DEFAULT_WORKSPACE_PREFS.backdropOpacity);
  } else if (storageKey === PROFILE_KEY_MAP.BALLISTICS_CUSTOM) {
    const ballistics = sanitizeCustomBallistics(value);
    if (!ballistics) return { valid: false, value: null };
    normalized = ballistics;
  } else if (ARRAY_STORAGE_KEYS.has(storageKey)) {
    if (!Array.isArray(value)) return { valid: false, value: null };
  } else if (OBJECT_STORAGE_KEYS.has(storageKey)) {
    if (value !== null && !isPlainObject(value)) return { valid: false, value: null };
  }

  let serialized;
  try {
    serialized = JSON.stringify(normalized);
  } catch {
    return { valid: false, value: null };
  }
  if (typeof serialized !== 'string' || serialized.length > MAX_ENTRY_BYTES) {
    return { valid: false, value: null };
  }
  return { valid: true, value: normalized, serialized };
}

function getWorkspaceDefaultValue(storageKey) {
  for (let i = 0; i < WORKSPACE_DEFAULT_ENTRIES.length; i++) {
    const [key, defaultVal] = WORKSPACE_DEFAULT_ENTRIES[i];
    if (key === storageKey) {
      return isPlainObject(defaultVal) ? { ...defaultVal } : defaultVal;
    }
  }
  return null;
}

function safeGetRaw(store, storageKey) {
  if (!store || typeof store.getItem !== 'function') return null;
  try {
    const raw = store.getItem(storageKey);
    return raw === undefined ? null : raw;
  } catch {
    return null;
  }
}

function safeSetJson(store, storageKey, value) {
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    store.setItem(storageKey, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function safeRemove(store, storageKey) {
  if (!store || typeof store.removeItem !== 'function') return false;
  try {
    store.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

function parseStoredJson(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, value: null };
  }
  try {
    const parsed = JSON.parse(raw);
    if (hasUnsafeStructure(parsed)) {
      return { ok: false, value: null };
    }
    return { ok: true, value: parsed };
  } catch {
    return { ok: false, value: null };
  }
}

function resolveAllowedKeySet(allowedKeys) {
  if (allowedKeys === undefined || allowedKeys === null) return null;
  const source = allowedKeys instanceof Set ? Array.from(allowedKeys) : allowedKeys;
  if (!Array.isArray(source)) return new Set();
  const resolved = new Set();
  for (let i = 0; i < source.length; i++) {
    const item = source[i];
    if (typeof item !== 'string' || DANGEROUS_KEYS.has(item)) continue;
    if (EXPORTABLE_STORAGE_KEYS.has(item)) {
      resolved.add(item);
    } else if (Object.prototype.hasOwnProperty.call(PROFILE_KEY_MAP, item)) {
      const mapped = PROFILE_KEY_MAP[item];
      if (EXPORTABLE_STORAGE_KEYS.has(mapped)) resolved.add(mapped);
    }
  }
  return resolved;
}

export function migrateStoredProfile({ storage } = {}) {
  const store = resolveStorage(storage);
  const healedKeys = [];
  const migratedKeys = [];

  if (!store) {
    return {
      ok: true,
      fromVersion: SCHEMA_VERSION,
      toVersion: SCHEMA_VERSION,
      healedKeys,
      migratedKeys,
    };
  }

  let hasAnyExistingKey = false;
  let storedVersion = null;
  let versionCorrupt = false;
  let studioStateVersion = null;

  for (const storageKey of ALL_KNOWN_STORAGE_KEYS) {
    const raw = safeGetRaw(store, storageKey);
    if (raw === null) continue;
    hasAnyExistingKey = true;

    const parsedRes = parseStoredJson(raw);
    if (!parsedRes.ok) {
      if (storageKey === SCHEMA_VERSION_KEY) {
        versionCorrupt = true;
      }
      if (WORKSPACE_DEFAULT_KEY_SET.has(storageKey)) {
        safeSetJson(store, storageKey, getWorkspaceDefaultValue(storageKey));
      } else {
        safeRemove(store, storageKey);
      }
      healedKeys.push(storageKey);
      continue;
    }

    if (storageKey === SCHEMA_VERSION_KEY) {
      if (
        typeof parsedRes.value === 'number' &&
        Number.isInteger(parsedRes.value) &&
        parsedRes.value >= 1 &&
        parsedRes.value <= SCHEMA_VERSION
      ) {
        storedVersion = parsedRes.value;
      } else {
        versionCorrupt = true;
        safeRemove(store, storageKey);
        healedKeys.push(storageKey);
      }
    } else if (storageKey === PROFILE_KEY_MAP.STUDIO_STATE_V2) {
      if (
        isPlainObject(parsedRes.value) &&
        typeof parsedRes.value.schemaVersion === 'number' &&
        Number.isInteger(parsedRes.value.schemaVersion) &&
        parsedRes.value.schemaVersion >= 1 &&
        parsedRes.value.schemaVersion < SCHEMA_VERSION
      ) {
        studioStateVersion = parsedRes.value.schemaVersion;
      }
    } else if (
      WORKSPACE_DEFAULT_KEY_SET.has(storageKey) ||
      ARRAY_STORAGE_KEYS.has(storageKey) ||
      OBJECT_STORAGE_KEYS.has(storageKey)
    ) {
      const checked = validateAndNormalizeEntry(storageKey, parsedRes.value);
      if (!checked.valid) {
        if (WORKSPACE_DEFAULT_KEY_SET.has(storageKey)) {
          safeSetJson(store, storageKey, getWorkspaceDefaultValue(storageKey));
        } else {
          safeRemove(store, storageKey);
        }
        healedKeys.push(storageKey);
      }
    }
  }

  let fromVersion;
  if (storedVersion !== null) {
    fromVersion = storedVersion;
  } else if (versionCorrupt) {
    fromVersion = 0;
  } else if (studioStateVersion !== null) {
    fromVersion = studioStateVersion;
  } else if (hasAnyExistingKey) {
    fromVersion = 1;
  } else {
    fromVersion = SCHEMA_VERSION;
  }

  // Promote legacy storage aliases when canonical keys are absent (never mutates STUDIO_STATE_V2.schemaVersion).
  for (let i = 0; i < LEGACY_KEY_MIGRATIONS.length; i++) {
    const [legacyKey, canonicalKey] = LEGACY_KEY_MIGRATIONS[i];
    const canonicalRaw = safeGetRaw(store, canonicalKey);
    if (canonicalRaw !== null) continue;
    const legacyRaw = safeGetRaw(store, legacyKey);
    if (legacyRaw === null) continue;
    const parsedLegacy = parseStoredJson(legacyRaw);
    if (parsedLegacy.ok && safeSetJson(store, canonicalKey, parsedLegacy.value)) {
      migratedKeys.push(canonicalKey);
    }
  }

  if (fromVersion < SCHEMA_VERSION) {
    for (let i = 0; i < WORKSPACE_DEFAULT_ENTRIES.length; i++) {
      const [key, defaultVal] = WORKSPACE_DEFAULT_ENTRIES[i];
      if (safeGetRaw(store, key) === null) {
        const valueToWrite = isPlainObject(defaultVal) ? { ...defaultVal } : defaultVal;
        if (safeSetJson(store, key, valueToWrite)) {
          migratedKeys.push(key);
        }
      }
    }
  }

  if (storedVersion !== SCHEMA_VERSION) {
    if (safeSetJson(store, SCHEMA_VERSION_KEY, SCHEMA_VERSION) && fromVersion < SCHEMA_VERSION) {
      migratedKeys.push(SCHEMA_VERSION_KEY);
    }
  }

  return {
    ok: true,
    fromVersion,
    toVersion: SCHEMA_VERSION,
    healedKeys,
    migratedKeys,
  };
}

export function exportStudioProfileJson({ storage, appVersion = '9.0.0', extraData = null } = {}) {
  const store = resolveStorage(storage);
  const keys = {};

  if (store) {
    for (const storageKey of EXPORTABLE_STORAGE_KEYS) {
      const raw = safeGetRaw(store, storageKey);
      if (raw === null) continue;
      const parsedRes = parseStoredJson(raw);
      if (!parsedRes.ok) continue;
      keys[storageKey] = parsedRes.value;
    }
  }

  let safeExtraData = null;
  if (extraData !== null && extraData !== undefined && !hasUnsafeStructure(extraData)) {
    try {
      safeExtraData = JSON.parse(JSON.stringify(extraData));
    } catch {
      safeExtraData = null;
    }
  }

  const envelope = {
    magic: STUDIO_PROFILE_MAGIC,
    schemaVersion: SCHEMA_VERSION,
    appVersion: typeof appVersion === 'string' && appVersion.trim() ? appVersion.trim() : '9.0.0',
    exportedAt: new Date().toISOString(),
    keys,
    extraData: safeExtraData,
  };

  return JSON.stringify(envelope, null, 2);
}

export function importStudioProfileJson(rawJson, { storage, allowedKeys } = {}) {
  const appliedKeys = [];
  const skippedKeys = [];

  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: 0,
      error: 'Profile JSON must be a non-empty string.',
    };
  }
  if (rawJson.length > MAX_PROFILE_BYTES) {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: 0,
      error: 'Profile JSON exceeds maximum allowed size.',
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: 0,
      error: 'Invalid JSON syntax in profile file.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: 0,
      error: 'Profile payload must be a JSON object.',
    };
  }

  const envelopeKeys = Object.getOwnPropertyNames(parsed);
  for (let i = 0; i < envelopeKeys.length; i++) {
    if (DANGEROUS_KEYS.has(envelopeKeys[i])) {
      skippedKeys.push(envelopeKeys[i]);
      return {
        ok: false,
        appliedKeys,
        skippedKeys,
        schemaVersion: 0,
        error: 'Rejected unsafe prototype key in profile envelope.',
      };
    }
  }

  if (parsed.magic !== STUDIO_PROFILE_MAGIC) {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: 0,
      error: 'Invalid Sonora studio profile magic identifier.',
    };
  }

  const sourceVersion = parsed.schemaVersion;
  if (
    typeof sourceVersion !== 'number' ||
    !Number.isInteger(sourceVersion) ||
    sourceVersion < 1 ||
    sourceVersion > SCHEMA_VERSION
  ) {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: typeof sourceVersion === 'number' && Number.isFinite(sourceVersion) ? sourceVersion : 0,
      error: 'Unsupported or invalid profile schemaVersion.',
    };
  }

  if (!isPlainObject(parsed.keys)) {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: sourceVersion,
      error: 'Profile keys field must be a JSON object.',
    };
  }

  const allowedSet = resolveAllowedKeySet(allowedKeys);
  const stagedWrites = new Map();
  const rawKeyNames = Object.getOwnPropertyNames(parsed.keys);

  for (let i = 0; i < rawKeyNames.length; i++) {
    const key = rawKeyNames[i];
    if (DANGEROUS_KEYS.has(key)) {
      skippedKeys.push(key);
      continue;
    }
    if (!EXPORTABLE_STORAGE_KEYS.has(key)) {
      skippedKeys.push(key);
      continue;
    }
    if (allowedSet !== null && !allowedSet.has(key)) {
      skippedKeys.push(key);
      continue;
    }

    const checked = validateAndNormalizeEntry(key, parsed.keys[key]);
    if (!checked.valid) {
      skippedKeys.push(key);
      continue;
    }
    stagedWrites.set(key, checked.serialized);
  }

  // Upgrade older imported profiles cleanly in-memory before persisting.
  for (let i = 0; i < LEGACY_KEY_MIGRATIONS.length; i++) {
    const [legacyKey, canonicalKey] = LEGACY_KEY_MIGRATIONS[i];
    if (stagedWrites.has(canonicalKey)) continue;
    if (!stagedWrites.has(legacyKey)) continue;
    if (allowedSet !== null && !allowedSet.has(canonicalKey)) continue;
    stagedWrites.set(canonicalKey, stagedWrites.get(legacyKey));
  }

  if (sourceVersion < SCHEMA_VERSION) {
    for (let i = 0; i < WORKSPACE_DEFAULT_ENTRIES.length; i++) {
      const [key, defaultVal] = WORKSPACE_DEFAULT_ENTRIES[i];
      if (stagedWrites.has(key)) continue;
      if (allowedSet !== null && !allowedSet.has(key)) continue;
      stagedWrites.set(key, JSON.stringify(defaultVal));
    }
  }

  const store = resolveStorage(storage);
  if (!store || typeof store.setItem !== 'function') {
    return {
      ok: false,
      appliedKeys,
      skippedKeys,
      schemaVersion: SCHEMA_VERSION,
      error: 'No writable storage backend available.',
    };
  }

  for (const [storageKey, serialized] of stagedWrites.entries()) {
    try {
      store.setItem(storageKey, serialized);
      appliedKeys.push(storageKey);
    } catch {
      skippedKeys.push(storageKey);
    }
  }

  if (allowedSet === null && (appliedKeys.length > 0 || sourceVersion < SCHEMA_VERSION)) {
    safeSetJson(store, SCHEMA_VERSION_KEY, SCHEMA_VERSION);
  }

  return {
    ok: true,
    appliedKeys,
    skippedKeys,
    schemaVersion: SCHEMA_VERSION,
    error: null,
  };
}

export function resetStudioToFactoryDefaults({ storage, preserveKeys = [] } = {}) {
  const store = resolveStorage(storage);
  const clearedKeys = [];

  if (!store) {
    return { ok: true, clearedKeys };
  }

  const preserveSet = new Set();
  if (Array.isArray(preserveKeys)) {
    for (let i = 0; i < preserveKeys.length; i++) {
      const item = preserveKeys[i];
      if (typeof item !== 'string' || DANGEROUS_KEYS.has(item)) continue;
      preserveSet.add(item);
      if (Object.prototype.hasOwnProperty.call(PROFILE_KEY_MAP, item)) {
        preserveSet.add(PROFILE_KEY_MAP[item]);
      }
    }
  }

  for (const storageKey of ALL_KNOWN_STORAGE_KEYS) {
    if (preserveSet.has(storageKey)) continue;
    const existing = safeGetRaw(store, storageKey);
    if (existing !== null) {
      if (safeRemove(store, storageKey)) {
        clearedKeys.push(storageKey);
      }
    } else {
      safeRemove(store, storageKey);
    }
  }

  return { ok: true, clearedKeys };
}
