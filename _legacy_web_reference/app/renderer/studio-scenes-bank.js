// Sonora — Studio Showcase Scenes Bank & Bar-Quantized Setlist Director
// 8 curated factory showcase scenes pairing flagship visuals with Color Tint, EQ Overlay,
// Soundfield acoustics, Mastering EQ, AutoEQ reference curves, and DBFB/DSEE voicing.
// Strictly uses injected storage adapter ({ loadJson, saveJson }) — zero raw localStorage calls.

const SLOT_COUNT = 8;
const VALID_INTERVAL_BARS = Object.freeze([8, 16, 32]);
const DEFAULT_EQ_FREQS = Object.freeze([60, 230, 910, 3600, 12000]);
const DEFAULT_EQ_QS = Object.freeze([0.7, 1.0, 1.1, 1.0, 0.7]);
const DEFAULT_PEQ4 = Object.freeze([
  Object.freeze({ id: 'lowShelf', type: 'lowshelf', freq: 80, gainDb: 0, q: 0.707 }),
  Object.freeze({ id: 'lowMid', type: 'peaking', freq: 320, gainDb: 0, q: 1.0 }),
  Object.freeze({ id: 'highMid', type: 'peaking', freq: 2800, gainDb: 0, q: 1.0 }),
  Object.freeze({ id: 'highShelf', type: 'highshelf', freq: 10000, gainDb: 0, q: 0.707 }),
]);

function freezeScene(s) {
  return Object.freeze({
    ...s,
    eqGains: Object.freeze([...s.eqGains]),
    eqFreqs: Object.freeze([...(s.eqFreqs || DEFAULT_EQ_FREQS)]),
    eqQs: Object.freeze([...(s.eqQs || DEFAULT_EQ_QS)]),
    parametricEq4: Object.freeze((s.parametricEq4 || DEFAULT_PEQ4).map((b) => Object.freeze({ ...b }))),
    presetMacros: Object.freeze(s.presetMacros ? { ...s.presetMacros } : {}),
    isFactory: true,
  });
}

export const STUDIO_FACTORY_SCENES = Object.freeze([
  freezeScene({
    slot: 0,
    id: 'scene-factory-1-ukiyoe',
    name: 'Ukiyo-e Crest',
    shortLabel: 'Crest',
    desc: 'Hokusai carved woodblock wave crest · Arctic Cyan · Concert Hall · HD 600 Harman',
    presetId: 'cin3d-hokusai-woodblock-crest',
    colorTintHex: '#38bdf8',
    colorTintStrength: 0.18,
    eqMode: 'horizon',
    soundfield: 'hall',
    soundfieldMix: 0.16,
    eqPreset: 'sonyClear',
    eqGains: [1.5, -0.5, 0.5, 1.5, 2.0],
    eqFreqs: [60, 230, 910, 3600, 12000],
    eqQs: [0.7, 1.0, 1.1, 1.0, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 85, gainDb: 1.0, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 280, gainDb: -0.5, q: 1.1 },
      { id: 'highMid', type: 'peaking', freq: 3200, gainDb: 0.5, q: 1.0 },
      { id: 'highShelf', type: 'highshelf', freq: 10000, gainDb: 1.5, q: 0.707 },
    ],
    calEqProfileId: 'harman-hd600',
    dbfb: false,
    dbfbAmount: 0.55,
    dsee: false,
    tapeDrive: 0,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 1,
    id: 'scene-factory-2-abyssal',
    name: 'Abyssal Reef',
    shortLabel: 'Abyssal',
    desc: 'Wyland pelagic caustics & medusa bells · Silk Ribbon · Opera · HD 800 S Harman',
    presetId: 'cin3d-wyland-abyssal-caustics',
    colorTintHex: '#38bdf8',
    colorTintStrength: 0.24,
    eqMode: 'silk',
    soundfield: 'opera',
    soundfieldMix: 0.14,
    eqPreset: 'harmanTarget',
    eqGains: [2.0, 0.5, 0.0, 1.0, -0.5],
    eqFreqs: [55, 220, 910, 3400, 11500],
    eqQs: [0.7, 1.0, 1.1, 1.2, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 95, gainDb: 1.5, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 240, gainDb: 0.0, q: 1.0 },
      { id: 'highMid', type: 'peaking', freq: 2800, gainDb: 0.5, q: 1.2 },
      { id: 'highShelf', type: 'highshelf', freq: 9500, gainDb: -0.5, q: 0.707 },
    ],
    calEqProfileId: 'harman-hd800s',
    dbfb: false,
    dbfbAmount: 0.60,
    dsee: false,
    tapeDrive: 0,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 2,
    id: 'scene-factory-3-nebula',
    name: 'Unfold Nebula',
    shortLabel: 'Nebula',
    desc: 'Kurokawa star-formation shockwaves · Ultraviolet · Stadium · Arya Stealth Harman · DBFB',
    presetId: 'cin3d-kurokawa-unfold-nebula',
    colorTintHex: '#8b5cf6',
    colorTintStrength: 0.22,
    eqMode: 'trace',
    soundfield: 'stadium',
    soundfieldMix: 0.15,
    eqPreset: 'atmosCinema',
    eqGains: [2.0, -0.5, 0.5, 1.0, 1.5],
    eqFreqs: [50, 210, 960, 3800, 12500],
    eqQs: [0.68, 1.0, 1.0, 1.1, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 72, gainDb: 1.5, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 300, gainDb: -0.5, q: 1.15 },
      { id: 'highMid', type: 'peaking', freq: 3100, gainDb: 1.0, q: 0.95 },
      { id: 'highShelf', type: 'highshelf', freq: 11000, gainDb: 1.0, q: 0.707 },
    ],
    calEqProfileId: 'harman-arya-stealth',
    dbfb: true,
    dbfbAmount: 0.68,
    dsee: false,
    tapeDrive: 0.04,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 3,
    id: 'scene-factory-4-biophony',
    name: 'Biophony Floor',
    shortLabel: 'Biophony',
    desc: 'Wet-obsidian stratified spectrogram · Lab Emerald · Church · Meze 109 Pro Harman',
    presetId: 'cin3d-biophony-spectral-tapestry',
    colorTintHex: '#10b981',
    colorTintStrength: 0.18,
    eqMode: 'multiband',
    soundfield: 'church',
    soundfieldMix: 0.20,
    eqPreset: 'clarityTilt',
    eqGains: [-1.0, -0.5, 0.5, 1.5, 2.0],
    eqFreqs: [65, 240, 1000, 3900, 12000],
    eqQs: [0.75, 1.0, 1.1, 1.0, 0.72],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 80, gainDb: -1.0, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 360, gainDb: -0.5, q: 1.0 },
      { id: 'highMid', type: 'peaking', freq: 3400, gainDb: 1.0, q: 1.1 },
      { id: 'highShelf', type: 'highshelf', freq: 10500, gainDb: 1.5, q: 0.707 },
    ],
    calEqProfileId: 'harman-meze-109-pro',
    dbfb: false,
    dbfbAmount: 0.50,
    dsee: true,
    tapeDrive: 0,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 4,
    id: 'scene-factory-5-ferrofluid',
    name: 'Ferrofluid Studio',
    shortLabel: 'Ferro',
    desc: 'Neutral platinum obsidian crown · Studio Room · Original Palette · Flat Diffuse',
    presetId: 'cin3d-ferrofluid-crown',
    colorTintHex: '',
    colorTintStrength: 0.0,
    eqMode: 'off',
    soundfield: 'studio',
    soundfieldMix: 0.12,
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    eqFreqs: [60, 230, 910, 3600, 12000],
    eqQs: [0.7, 1.0, 1.1, 1.0, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 80, gainDb: 0, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 320, gainDb: 0, q: 1.0 },
      { id: 'highMid', type: 'peaking', freq: 2800, gainDb: 0, q: 1.0 },
      { id: 'highShelf', type: 'highshelf', freq: 10000, gainDb: 0, q: 0.707 },
    ],
    calEqProfileId: 'studio-flat-diffuse',
    dbfb: false,
    dbfbAmount: 0.60,
    dsee: false,
    tapeDrive: 0,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 5,
    id: 'scene-factory-6-accelerator',
    name: 'Curl Accelerator',
    shortLabel: 'Curl',
    desc: 'Kinetic curl particle accelerator · Tungsten Amber · Jazz Club · MDR-Z1R · DBFB Punch',
    presetId: 'cin3d-kinetic-curl-accelerator',
    colorTintHex: '#f59e0b',
    colorTintStrength: 0.22,
    eqMode: 'mirror',
    soundfield: 'jazz',
    soundfieldMix: 0.13,
    eqPreset: 'clubSub',
    eqGains: [2.5, 0.5, -0.5, 1.0, 1.5],
    eqFreqs: [52, 195, 840, 3500, 12000],
    eqQs: [0.72, 1.05, 1.2, 1.0, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 65, gainDb: 2.0, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 260, gainDb: -1.0, q: 1.25 },
      { id: 'highMid', type: 'peaking', freq: 2900, gainDb: 1.0, q: 1.0 },
      { id: 'highShelf', type: 'highshelf', freq: 10000, gainDb: 1.0, q: 0.707 },
    ],
    calEqProfileId: 'harman-sony-mdr-z1r',
    dbfb: true,
    dbfbAmount: 0.75,
    dsee: false,
    tapeDrive: 0.06,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 6,
    id: 'scene-factory-7-highway',
    name: 'Horizon Dusk',
    shortLabel: 'Highway',
    desc: 'Grounded twilight asphalt pass · Champagne Gold · Hall · DT 1990 Pro Harman · DSEE',
    presetId: 'cin3d-vector-highway',
    colorTintHex: '#e6c48a',
    colorTintStrength: 0.20,
    eqMode: 'preset',
    soundfield: 'hall',
    soundfieldMix: 0.16,
    eqPreset: 'jdmContour',
    eqGains: [1.5, -0.5, 0.5, 1.5, 2.0],
    eqFreqs: [60, 240, 910, 3600, 12000],
    eqQs: [0.7, 1.0, 1.1, 1.05, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 80, gainDb: 1.5, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 290, gainDb: -0.5, q: 1.2 },
      { id: 'highMid', type: 'peaking', freq: 3200, gainDb: 1.0, q: 1.0 },
      { id: 'highShelf', type: 'highshelf', freq: 11500, gainDb: 1.5, q: 0.707 },
    ],
    calEqProfileId: 'harman-dt1990',
    dbfb: false,
    dbfbAmount: 0.65,
    dsee: true,
    tapeDrive: 0.04,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
  freezeScene({
    slot: 7,
    id: 'scene-factory-8-tektronix',
    name: 'Tektronix Lab',
    shortLabel: 'Lab',
    desc: 'Reference RSA5126B DPX analyzer · Zero tint · Dry Flat Reference · HD 650 Harman',
    presetId: 'spec-rtsa-dpx',
    colorTintHex: '',
    colorTintStrength: 0.0,
    eqMode: 'off',
    soundfield: 'off',
    soundfieldMix: 0.0,
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    eqFreqs: [60, 230, 910, 3600, 12000],
    eqQs: [0.7, 1.0, 1.1, 1.0, 0.7],
    parametricEq4: [
      { id: 'lowShelf', type: 'lowshelf', freq: 80, gainDb: 0, q: 0.707 },
      { id: 'lowMid', type: 'peaking', freq: 320, gainDb: 0, q: 1.0 },
      { id: 'highMid', type: 'peaking', freq: 2800, gainDb: 0, q: 1.0 },
      { id: 'highShelf', type: 'highshelf', freq: 10000, gainDb: 0, q: 0.707 },
    ],
    calEqProfileId: 'harman-hd650',
    dbfb: false,
    dbfbAmount: 0.50,
    dsee: false,
    tapeDrive: 0,
    delayMix: 0,
    limiterCeiling: -0.2,
  }),
]);

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : (n > hi ? hi : n);
}

function clonePresetMacrosMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [presetId, map] of Object.entries(raw)) {
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    const cleanPreset = {};
    let hasAny = false;
    for (const [macroId, val] of Object.entries(map)) {
      const n = Number(val);
      if (Number.isFinite(n)) {
        cleanPreset[macroId] = n;
        hasAny = true;
      }
    }
    if (hasAny) out[String(presetId)] = cleanPreset;
  }
  return out;
}

export function normalizeStudioScene(scene) {
  return cloneScene(scene);
}

function cloneScene(scene) {
  if (!scene || typeof scene !== 'object') return null;
  return {
    slot: clamp(scene.slot | 0, 0, SLOT_COUNT - 1),
    id: String(scene.id || `scene-slot-${scene.slot ?? 0}`),
    name: String(scene.name || `Scene ${(scene.slot ?? 0) + 1}`),
    shortLabel: String(scene.shortLabel || scene.name || `S${(scene.slot ?? 0) + 1}`).slice(0, 12),
    desc: String(scene.desc || ''),
    presetId: String(scene.presetId || 'cin3d-kinetic-curl-accelerator'),
    colorTintHex: typeof scene.colorTintHex === 'string' ? scene.colorTintHex : '',
    colorTintStrength: clamp(scene.colorTintStrength ?? 0, 0, 0.85),
    eqMode: String(scene.eqMode || 'preset'),
    soundfield: String(scene.soundfield || 'off'),
    soundfieldMix: clamp(scene.soundfieldMix ?? 0, 0, 1),
    eqPreset: String(scene.eqPreset || 'flat'),
    eqGains: Array.from({ length: 5 }, (_, i) => clamp(scene.eqGains?.[i] ?? 0, -12, 12)),
    eqFreqs: Array.from({ length: 5 }, (_, i) => clamp(scene.eqFreqs?.[i] ?? DEFAULT_EQ_FREQS[i], 20, 20000)),
    eqQs: Array.from({ length: 5 }, (_, i) => clamp(scene.eqQs?.[i] ?? DEFAULT_EQ_QS[i], 0.25, 12)),
    parametricEq4: Array.from({ length: 4 }, (_, i) => {
      const def = DEFAULT_PEQ4[i];
      const src = scene.parametricEq4?.[i];
      return {
        id: def.id,
        type: (src && typeof src.type === 'string') ? src.type : def.type,
        freq: clamp(src?.freq ?? def.freq, 20, 20000),
        gainDb: clamp(src?.gainDb ?? 0, -12, 12),
        q: clamp(src?.q ?? def.q, 0.25, 12),
      };
    }),
    calEqProfileId: scene.calEqProfileId ? String(scene.calEqProfileId) : null,
    dbfb: Boolean(scene.dbfb),
    dbfbAmount: clamp(scene.dbfbAmount ?? 1.0, 0, 1),
    dsee: Boolean(scene.dsee),
    tapeDrive: clamp(scene.tapeDrive ?? 0, 0, 1),
    delayMix: clamp(scene.delayMix ?? 0, 0, 1),
    crossfeedMode: (scene.crossfeedMode === 'monitors-60' || scene.crossfeedMode === 'nearfield-45') ? scene.crossfeedMode : 'off',
    limiterCeiling: clamp(scene.limiterCeiling ?? -0.2, -36, 0),
    presetMacros: clonePresetMacrosMap(scene.presetMacros),
    ...(scene.splitCockpit && typeof scene.splitCockpit === 'object' ? {
      splitCockpit: {
        enabled: Boolean(scene.splitCockpit.enabled),
        ratio: clamp(scene.splitCockpit.ratio ?? 0.64, 0.50, 0.75),
        companionId: String(scene.splitCockpit.companionId || 'hw-sony-909es-stack'),
      },
    } : {}),
    isFactory: Boolean(scene.isFactory),
    ...(scene.updatedAt ? { updatedAt: Number(scene.updatedAt) } : {}),
  };
}

export class StudioScenesBank {
  constructor({ loadJson = null, saveJson = null } = {}) {
    this._loadJson = typeof loadJson === 'function' ? loadJson : null;
    this._saveJson = typeof saveJson === 'function' ? saveJson : null;
    this._slots = STUDIO_FACTORY_SCENES.map((s) => cloneScene(s));
    this._hydrate();
  }

  _hydrate() {
    if (!this._loadJson) return;
    let stored = null;
    try {
      stored = this._loadJson();
    } catch {
      stored = null;
    }
    if (!Array.isArray(stored)) return;
    for (let i = 0; i < SLOT_COUNT; i++) {
      const entry = stored[i];
      if (entry && typeof entry === 'object' && entry.presetId) {
        const merged = cloneScene({ ...STUDIO_FACTORY_SCENES[i], ...entry, slot: i, isFactory: Boolean(entry.isFactory) });
        if (merged) this._slots[i] = merged;
      }
    }
  }

  _persist() {
    if (!this._saveJson) return false;
    try {
      const payload = this._slots.map((s) => cloneScene(s));
      this._saveJson(payload);
      return true;
    } catch {
      return false;
    }
  }

  captureSnapshot(state = {}) {
    const s = state || {};
    const calProfileId = typeof s.calEqProfileId === 'string'
      ? s.calEqProfileId
      : (s.calEqProfile && typeof s.calEqProfile.id === 'string' ? s.calEqProfile.id : null);
    return {
      presetId: String(s.presetId || s.activePresetId || 'cin3d-kinetic-curl-accelerator'),
      colorTintHex: typeof s.colorTintHex === 'string' ? s.colorTintHex : '',
      colorTintStrength: clamp(s.colorTintStrength ?? 0, 0, 0.85),
      eqMode: String(s.eqMode || s.eqLineStyle || 'preset'),
      soundfield: String(s.soundfield || 'off'),
      soundfieldMix: clamp(s.soundfieldMix ?? 0.16, 0, 1),
      eqPreset: String(s.eqPreset || 'flat'),
      eqGains: Array.from({ length: 5 }, (_, i) => clamp(s.eqGains?.[i] ?? 0, -12, 12)),
      eqFreqs: Array.from({ length: 5 }, (_, i) => clamp(s.eqFreqs?.[i] ?? DEFAULT_EQ_FREQS[i], 20, 20000)),
      eqQs: Array.from({ length: 5 }, (_, i) => clamp(s.eqQs?.[i] ?? DEFAULT_EQ_QS[i], 0.25, 12)),
      parametricEq4: Array.from({ length: 4 }, (_, i) => {
        const def = DEFAULT_PEQ4[i];
        const src = s.parametricEq4?.[i];
        return {
          id: def.id,
          type: (src && typeof src.type === 'string') ? src.type : def.type,
          freq: clamp(src?.freq ?? def.freq, 20, 20000),
          gainDb: clamp(src?.gainDb ?? 0, -12, 12),
          q: clamp(src?.q ?? def.q, 0.25, 12),
        };
      }),
      calEqProfileId: calProfileId,
      dbfb: Boolean(s.dbfb),
      dbfbAmount: clamp(s.dbfbAmount ?? 1.0, 0, 1),
      dsee: Boolean(s.dsee),
      tapeDrive: clamp(s.tapeDrive ?? 0, 0, 1),
      delayMix: clamp(s.delayMix ?? 0, 0, 1),
      crossfeedMode: (s.crossfeedMode === 'monitors-60' || s.crossfeedMode === 'nearfield-45') ? s.crossfeedMode : 'off',
      limiterCeiling: clamp(s.limiterCeiling ?? -0.2, -36, 0),
      presetMacros: clonePresetMacrosMap(s.presetMacros),
      ...(s.splitCockpit && typeof s.splitCockpit === 'object' ? {
        splitCockpit: {
          enabled: Boolean(s.splitCockpit.enabled),
          ratio: clamp(s.splitCockpit.ratio ?? 0.64, 0.50, 0.75),
          companionId: String(s.splitCockpit.companionId || 'hw-sony-909es-stack'),
        },
      } : {}),
    };
  }

  getScene(slotIdx) {
    const idx = Number(slotIdx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= SLOT_COUNT) return null;
    return cloneScene(this._slots[idx]);
  }

  getAllScenes() {
    return this._slots.map((s) => cloneScene(s));
  }

  saveScene(slotIdx, snapshot, name = '') {
    const idx = Number(slotIdx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= SLOT_COUNT) return null;
    const base = this._slots[idx] || STUDIO_FACTORY_SCENES[idx];
    const cleanSnap = this.captureSnapshot(snapshot || {});
    const cleanName = typeof name === 'string' && name.trim().length > 0
      ? name.trim().slice(0, 32)
      : base.name;
    const saved = cloneScene({
      ...base,
      ...cleanSnap,
      slot: idx,
      id: `scene-user-${idx + 1}`,
      name: cleanName,
      shortLabel: cleanName.split(/\s+/)[0].slice(0, 12),
      desc: `User scene · ${cleanSnap.presetId} · ${cleanSnap.soundfield}`,
      isFactory: false,
      updatedAt: Date.now(),
    });
    this._slots[idx] = saved;
    this._persist();
    return cloneScene(saved);
  }

  resetSlot(slotIdx) {
    const idx = Number(slotIdx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= SLOT_COUNT) return null;
    this._slots[idx] = cloneScene(STUDIO_FACTORY_SCENES[idx]);
    this._persist();
    return cloneScene(this._slots[idx]);
  }

  resetAll() {
    this._slots = STUDIO_FACTORY_SCENES.map((s) => cloneScene(s));
    this._persist();
    return this.getAllScenes();
  }
}

export function createStudioScenesBank(adapter = {}) {
  return new StudioScenesBank(adapter);
}

/**
 * Bar-Quantized Setlist Director.
 * Counts 4-beat musical bars from beatPhase wrap and/or downbeatPulse rising edges
 * with debounce so a single transient never double-fires a beat.
 */
export class BarQuantizedSetlistDirector {
  constructor({ intervalBars = 'off', slotCount = SLOT_COUNT, minBeatGapMs = 190 } = {}) {
    this.slotCount = Math.max(1, Math.floor(Number(slotCount) || SLOT_COUNT));
    this.minBeatGapMs = Math.max(60, Number(minBeatGapMs) || 190);
    this.intervalBars = 'off';
    this.barCount = 0;
    this.beatCount = 0;
    this.nextSlotIdx = 0;
    this._prevBeatPhase = null;
    this._prevDownbeat = 0;
    this._lastBeatMs = -Infinity;
    this.setIntervalBars(intervalBars);
  }

  setIntervalBars(bars) {
    if (bars === 'off' || bars === 0 || bars === null || bars === undefined) {
      this.intervalBars = 'off';
      return this.intervalBars;
    }
    const n = Number(bars);
    if (VALID_INTERVAL_BARS.includes(n)) {
      this.intervalBars = n;
    } else {
      this.intervalBars = 'off';
    }
    return this.intervalBars;
  }

  reset(startSlotIdx = 0) {
    this.barCount = 0;
    this.beatCount = 0;
    this.nextSlotIdx = ((Math.floor(Number(startSlotIdx) || 0) % this.slotCount) + this.slotCount) % this.slotCount;
    this._prevBeatPhase = null;
    this._prevDownbeat = 0;
    this._lastBeatMs = -Infinity;
  }

  step({ beatPhase = 0, downbeatPulse = 0, nowMs = 0, currentSlotIdx = null } = {}) {
    const phaseRaw = Number(beatPhase);
    const phase = Number.isFinite(phaseRaw) ? clamp(phaseRaw, 0, 1) : 0;
    const pulseRaw = Number(downbeatPulse);
    const pulse = Number.isFinite(pulseRaw) ? clamp(pulseRaw, 0, 1) : 0;
    const tMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : 0;

    if (Number.isInteger(currentSlotIdx) && currentSlotIdx >= 0 && currentSlotIdx < this.slotCount) {
      this.nextSlotIdx = currentSlotIdx;
    }

    const wrappedPhase = this._prevBeatPhase !== null && this._prevBeatPhase > 0.65 && phase < 0.35;
    const pulseRising = pulse >= 0.55 && this._prevDownbeat < 0.55;
    this._prevBeatPhase = phase;
    this._prevDownbeat = pulse;

    let triggeredSlotIdx = null;

    if (this.intervalBars !== 'off' && (wrappedPhase || pulseRising)) {
      const elapsed = tMs - this._lastBeatMs;
      const canFire = !Number.isFinite(this._lastBeatMs) || elapsed >= this.minBeatGapMs || elapsed < 0;
      if (canFire) {
        this._lastBeatMs = tMs;
        this.beatCount += 1;
        if (this.beatCount % 4 === 0) {
          this.barCount += 1;
          if (this.barCount > 0 && this.barCount % this.intervalBars === 0) {
            this.nextSlotIdx = (this.nextSlotIdx + 1) % this.slotCount;
            triggeredSlotIdx = this.nextSlotIdx;
          }
        }
      }
    }

    return {
      barCount: this.barCount,
      beatCount: this.beatCount,
      triggeredSlotIdx,
    };
  }
}
