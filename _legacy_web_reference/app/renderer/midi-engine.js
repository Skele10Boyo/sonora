// Sonora — Web MIDI Engine Barrel Re-Export
// Preserves the existing ./midi-engine.js entrypoint while delegating to ./midi-controller.js.

export {
  DEFAULT_MIDI_MAP,
  MIDI_TARGET_GROUPS,
  SonoraMidiController,
} from './midi-controller.js';
