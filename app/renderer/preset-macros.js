// Sonora Per-Preset Live Macro Registry & Zero-GC State Store
// Provides deeply frozen descriptor definitions, O(1) zero-allocation live value
// reads for 3D render loops, clamped MIDI CC slot mapping, and snapshot import/export.
// Named ES exports ONLY for app/build-preview.mjs compatibility.

function freezeMacroList(list) {
  return Object.freeze(list.map((m) => Object.freeze({ ...m })));
}

export const PRESET_MACRO_REGISTRY = Object.freeze({
  'cin3d-wyland-abyssal-caustics': freezeMacroList([
    { id: 'sensitivity', label: 'Sensitivity', min: 0.25, max: 2.5, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'peakLift', label: 'Peak Lift', min: 0.0, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'rangeOfMotion', label: 'Range of Motion', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'pulseSpeed', label: 'Pulse Speed', min: 0.25, max: 2.5, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-hokusai-woodblock-crest': freezeMacroList([
    { id: 'printEdition', label: 'Print Edition (Nocturnal Bero-Ai <-> Washi Ivory)', min: 0.0, max: 1.0, default: 0.15, step: 0.01, unit: '' },
    { id: 'waveCrestRelief', label: 'Wave Crest Relief', min: 0.4, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'seaFoamSpray', label: 'Sea-Foam Spray', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-skunkworks-mach-plume': freezeMacroList([
    { id: 'afterburnerThrust', label: 'Afterburner Reheat Thrust', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'nozzlePressureRatio', label: 'Nozzle Pressure Ratio (Mach Diamond Spacing)', min: 0.5, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'schlierenShimmer', label: 'Schlieren Heat Shimmer', min: 0.0, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-lozano-voice-array': freezeMacroList([
    { id: 'atriumHazeDensity', label: 'Atrium Haze Density', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'beamApertureFocus', label: 'Beam Aperture Focus', min: 0.4, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'formantElevationSpan', label: 'Formant Elevation Span', min: 0.3, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-vector-highway': freezeMacroList([
    { id: 'cruiseVelocity', label: 'Cruise Velocity', min: 0.25, max: 2.5, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'wetAsphaltSpecular', label: 'Wet Asphalt Specular', min: 0.1, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'duskHorizonGlow', label: 'Dusk Horizon Glow', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-kinetic-curl-accelerator': freezeMacroList([
    { id: 'curlTurbulence', label: 'Curl Turbulence', min: 0.25, max: 2.5, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'shockwaveImpulse', label: 'Shockwave Impulse', min: 0.0, max: 2.2, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'ribbonTrailLength', label: 'Ribbon Trail Length', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-ikeda-test-pattern': freezeMacroList([
    { id: 'barcodeBitDensity', label: 'Barcode Bit Density', min: 0.4, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'pulseVelocity', label: 'Pulse Velocity', min: 0.25, max: 2.5, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'contrastClamp', label: 'Contrast Clamp', min: 0.4, max: 1.6, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-henke-equation-manifold': freezeMacroList([
    { id: 'harmonicRatioMorph', label: 'Harmonic Ratio Morph', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'laserPersistence', label: 'Laser Persistence', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'chamberHaze', label: 'Chamber Haze', min: 0.2, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-vogel-sonic-sculpture': freezeMacroList([
    { id: 'stringExcursion', label: 'String Excursion', min: 0.3, max: 2.2, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'overtoneModeOrder', label: 'Overtone Mode Order', min: 1.0, max: 4.0, default: 2.0, step: 0.1, unit: '' },
    { id: 'dampingDecay', label: 'Damping Decay', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-wellenwanne-caustics': freezeMacroList([
    { id: 'waveAmplitude', label: 'Wave Amplitude', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'causticDispersion', label: 'Caustic Dispersion', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'transducerDrive', label: 'Transducer Drive', min: 0.3, max: 2.2, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-cymatic-ferrofluid-plate': freezeMacroList([
    { id: 'modalFrequencyOrder', label: 'Modal Frequency Order', min: 0.5, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'spikeExcursion', label: 'Spike Excursion', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'rimGrazing', label: 'Rim Grazing', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-sony-turntable': freezeMacroList([
    { id: 'platterRpmMode', label: 'Platter RPM Mode', min: 33.33, max: 45.0, default: 33.33, step: 11.67, unit: ' RPM' },
    { id: 'quartzStrobeGlow', label: 'Quartz Strobe Glow', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'plinthRimLight', label: 'Plinth Rim Light', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-biophony-spectral-tapestry': freezeMacroList([
    { id: 'canopyStrataLift', label: 'Canopy Strata Lift', min: 0.4, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'ribbonLuminance', label: 'Ribbon Luminance', min: 0.3, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'mirrorReflectivity', label: 'Mirror Reflectivity', min: 0.2, max: 1.8, default: 1.0, step: 0.05, unit: 'x' },
  ]),
  'cin3d-kurokawa-unfold-nebula': freezeMacroList([
    { id: 'filamentDensity', label: 'Filament Density', min: 0.4, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'accretionShockGain', label: 'Accretion Shock Gain', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
    { id: 'starfieldIncandescence', label: 'Starfield Incandescence', min: 0.3, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ]),
});

const EMPTY_MACROS = Object.freeze([]);
const EMPTY_VALUES = Object.freeze({});
const PRESET_IDS = Object.freeze(Object.keys(PRESET_MACRO_REGISTRY));

// Pre-allocated mutable live store and descriptor lookup (zero per-frame heap allocations)
const _liveStore = Object.create(null);
const _descLookup = Object.create(null);

for (let i = 0; i < PRESET_IDS.length; i++) {
  const pid = PRESET_IDS[i];
  const defs = PRESET_MACRO_REGISTRY[pid];
  const valuesObj = {};
  const mapObj = Object.create(null);
  for (let j = 0; j < defs.length; j++) {
    const d = defs[j];
    valuesObj[d.id] = d.default;
    mapObj[d.id] = d;
  }
  _liveStore[pid] = valuesObj;
  _descLookup[pid] = mapObj;
}

function clampFinite(value, min, max, fallback) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  if (num < min) return min;
  if (num > max) return max;
  return num;
}

/**
 * Returns the frozen macro descriptor array for `presetId`, or an empty frozen array.
 */
export function getPresetMacros(presetId) {
  if (typeof presetId !== 'string') return EMPTY_MACROS;
  return Object.prototype.hasOwnProperty.call(PRESET_MACRO_REGISTRY, presetId)
    ? PRESET_MACRO_REGISTRY[presetId]
    : EMPTY_MACROS;
}

/**
 * Returns `true` if `presetId` declares one or more live macros.
 */
export function hasPresetMacros(presetId) {
  return getPresetMacros(presetId).length > 0;
}

/**
 * Returns the pre-allocated mutable live values object `{ [macroId]: number }` for
 * `presetId` (zero GC allocation in hot animation/render loops).
 */
export function getMacroValues(presetId) {
  if (typeof presetId !== 'string') return EMPTY_VALUES;
  const store = _liveStore[presetId];
  return store || EMPTY_VALUES;
}

/**
 * Clamps `value` to the macro's `[min, max]` range (falling back to default on
 * `NaN`/`Infinity`/invalid inputs), mutates the live store in-place, and returns
 * the clamped number (or `null` if the preset/macro is unknown).
 */
export function setMacroValue(presetId, macroId, value) {
  if (typeof presetId !== 'string' || typeof macroId !== 'string') return null;
  const defsMap = _descLookup[presetId];
  const store = _liveStore[presetId];
  if (!defsMap || !store) return null;
  const desc = defsMap[macroId];
  if (!desc) return null;
  const clamped = clampFinite(value, desc.min, desc.max, desc.default);
  store[macroId] = clamped;
  return clamped;
}

/**
 * Maps a normalized `0..1` MIDI CC input onto macro `slotIndex` (`0..3`) within
 * `[min, max]` and updates the live store in-place. Returns the clamped value,
 * or `null` if the slot index is unused or invalid.
 */
export function setMacroValueBySlot(presetId, slotIndex, normalized01) {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) return null;
  const defs = getPresetMacros(presetId);
  if (slotIndex >= defs.length) return null;
  const desc = defs[slotIndex];
  const norm = clampFinite(normalized01, 0.0, 1.0, (desc.default - desc.min) / Math.max(1e-6, desc.max - desc.min));
  const mapped = desc.min + norm * (desc.max - desc.min);
  return setMacroValue(presetId, desc.id, mapped);
}

/**
 * Resets one preset's macros (or all presets when `presetId` is omitted/null) to
 * their default values and returns `getMacroValues(presetId)`.
 */
export function resetPresetMacros(presetId) {
  if (presetId === undefined || presetId === null) {
    for (let i = 0; i < PRESET_IDS.length; i++) {
      const pid = PRESET_IDS[i];
      const defs = PRESET_MACRO_REGISTRY[pid];
      const store = _liveStore[pid];
      for (let j = 0; j < defs.length; j++) {
        store[defs[j].id] = defs[j].default;
      }
    }
    return EMPTY_VALUES;
  }
  const defs = getPresetMacros(presetId);
  const store = _liveStore[presetId];
  if (defs.length > 0 && store) {
    for (let j = 0; j < defs.length; j++) {
      store[defs[j].id] = defs[j].default;
    }
  }
  return getMacroValues(presetId);
}

/**
 * Exports a plain cloned `{ [macroId]: number }` snapshot for `presetId`.
 */
export function exportMacroSnapshot(presetId) {
  const out = {};
  const defs = getPresetMacros(presetId);
  const store = _liveStore[presetId];
  if (!defs.length || !store) return out;
  for (let i = 0; i < defs.length; i++) {
    const id = defs[i].id;
    out[id] = store[id];
  }
  return out;
}

/**
 * Exports a plain cloned `{ [presetId]: { [macroId]: number } }` snapshot across all presets.
 */
export function exportAllMacrosSnapshot() {
  const out = {};
  for (let i = 0; i < PRESET_IDS.length; i++) {
    const pid = PRESET_IDS[i];
    out[pid] = exportMacroSnapshot(pid);
  }
  return out;
}

/**
 * Safely imports a partial or complete `{ [macroId]: number }` object into `presetId`.
 */
export function importMacroSnapshot(presetId, valuesObj) {
  if (typeof presetId !== 'string' || !valuesObj || typeof valuesObj !== 'object') {
    return getMacroValues(presetId);
  }
  const defs = getPresetMacros(presetId);
  if (!defs.length) return EMPTY_VALUES;
  for (let i = 0; i < defs.length; i++) {
    const id = defs[i].id;
    if (Object.prototype.hasOwnProperty.call(valuesObj, id)) {
      setMacroValue(presetId, id, valuesObj[id]);
    }
  }
  return getMacroValues(presetId);
}

/**
 * Safely imports a `{ [presetId]: { [macroId]: number } }` snapshot map across all known presets.
 */
export function importAllMacrosSnapshot(allMap) {
  if (allMap && typeof allMap === 'object') {
    for (let i = 0; i < PRESET_IDS.length; i++) {
      const pid = PRESET_IDS[i];
      if (Object.prototype.hasOwnProperty.call(allMap, pid)) {
        importMacroSnapshot(pid, allMap[pid]);
      }
    }
  }
  return exportAllMacrosSnapshot();
}
