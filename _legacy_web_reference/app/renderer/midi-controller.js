// Sonora — Web MIDI Hardware Controller Engine & Live MIDI Learn
// Connects physical USB/Bluetooth MIDI fader & knob surfaces (e.g., Korg nanoKONTROL,
// Akai APC/LPD8, Novation LaunchControl, Behringer X-Touch) directly to Sonora EQ bands,
// 10-band ISO graphic EQ, Master Volume, Bass Contour, Harmonic Air, Soundfield,
// Stage Optics, AutoEQ Calibration Bypass, Transport, and Preset Stepping.

export const DEFAULT_MIDI_MAP = Object.freeze({
  eq0:         Object.freeze({ type: 'cc', num: 16, label: '60 Hz EQ Band 1' }),
  eq1:         Object.freeze({ type: 'cc', num: 17, label: '230 Hz EQ Band 2' }),
  eq2:         Object.freeze({ type: 'cc', num: 18, label: '910 Hz EQ Band 3' }),
  eq3:         Object.freeze({ type: 'cc', num: 19, label: '3.6 kHz EQ Band 4' }),
  eq4:         Object.freeze({ type: 'cc', num: 20, label: '12 kHz EQ Band 5' }),
  geq0:        Object.freeze({ type: 'cc', num: 21, label: 'ISO EQ 31.25 Hz' }),
  geq1:        Object.freeze({ type: 'cc', num: 22, label: 'ISO EQ 62.5 Hz' }),
  geq2:        Object.freeze({ type: 'cc', num: 23, label: 'ISO EQ 125 Hz' }),
  geq3:        Object.freeze({ type: 'cc', num: 24, label: 'ISO EQ 250 Hz' }),
  geq4:        Object.freeze({ type: 'cc', num: 25, label: 'ISO EQ 500 Hz' }),
  geq5:        Object.freeze({ type: 'cc', num: 26, label: 'ISO EQ 1 kHz' }),
  geq6:        Object.freeze({ type: 'cc', num: 27, label: 'ISO EQ 2 kHz' }),
  geq7:        Object.freeze({ type: 'cc', num: 28, label: 'ISO EQ 4 kHz' }),
  geq8:        Object.freeze({ type: 'cc', num: 29, label: 'ISO EQ 8 kHz' }),
  geq9:        Object.freeze({ type: 'cc', num: 30, label: 'ISO EQ 16 kHz' }),
  volume:      Object.freeze({ type: 'cc', num: 7,  label: 'Master Volume' }),
  sfMix:       Object.freeze({ type: 'cc', num: 91, label: 'Soundfield Wet Mix' }),
  sfDecay:     Object.freeze({ type: 'cc', num: 93, label: 'Soundfield Decay Scale' }),
  tapeDrive:   Object.freeze({ type: 'cc', num: 71, label: 'Analog Tape Warmth' }),
  stageExp:    Object.freeze({ type: 'cc', num: 72, label: 'Stage HDR Exposure' }),
  stageBloom:  Object.freeze({ type: 'cc', num: 73, label: 'Optical Highlight Bloom' }),
  stereoWidth: Object.freeze({ type: 'cc', num: 74, label: 'M/S Stereo Width' }),
  dbfb:        Object.freeze({ type: 'cc', num: 64, label: 'Toggle Bass Contour', toggle: true }),
  dsee:        Object.freeze({ type: 'cc', num: 65, label: 'Toggle Harmonic Air', toggle: true }),
  sfCycle:     Object.freeze({ type: 'cc', num: 66, label: 'Cycle Acoustic Space', toggle: true }),
  masterAB:    Object.freeze({ type: 'cc', num: 67, label: 'Master A/B Dry Compare', toggle: true }),
  calBypass:   Object.freeze({ type: 'cc', num: 68, label: 'AutoEQ Calibration Bypass', toggle: true }),
  crossfeed:   Object.freeze({ type: 'cc', num: 69, label: 'Cycle Binaural Crossfeed', toggle: true }),
  prevPres:    Object.freeze({ type: 'cc', num: 58, label: 'Previous Visual', toggle: true }),
  nextPres:    Object.freeze({ type: 'cc', num: 59, label: 'Next Visual', toggle: true }),
  playPause:   Object.freeze({ type: 'cc', num: 41, label: 'Play / Pause', toggle: true }),
  macro1:      Object.freeze({ type: 'cc', num: 46, label: 'Preset Macro 1' }),
  macro2:      Object.freeze({ type: 'cc', num: 47, label: 'Preset Macro 2' }),
  macro3:      Object.freeze({ type: 'cc', num: 48, label: 'Preset Macro 3' }),
  macro4:      Object.freeze({ type: 'cc', num: 49, label: 'Preset Macro 4' }),
});

export const MIDI_TARGETS = DEFAULT_MIDI_MAP;

export const MIDI_TARGET_GROUPS = Object.freeze([
  Object.freeze({
    id: 'mastering',
    label: 'Mastering & DSP',
    keys: Object.freeze([
      'volume',
      'sfMix',
      'sfDecay',
      'tapeDrive',
      'stereoWidth',
      'dbfb',
      'dsee',
      'sfCycle',
      'crossfeed',
      'calBypass',
      'masterAB',
    ]),
  }),
  Object.freeze({
    id: 'eq5',
    label: '5-Band Tone EQ',
    keys: Object.freeze(['eq0', 'eq1', 'eq2', 'eq3', 'eq4']),
  }),
  Object.freeze({
    id: 'geq10',
    label: '10-Band ISO Graphic EQ',
    keys: Object.freeze(['geq0', 'geq1', 'geq2', 'geq3', 'geq4', 'geq5', 'geq6', 'geq7', 'geq8', 'geq9']),
  }),
  Object.freeze({
    id: 'stage',
    label: 'Stage Optics & Cinema',
    keys: Object.freeze(['stageExp', 'stageBloom']),
  }),
  Object.freeze({
    id: 'macros',
    label: 'Per-Preset Macros (1–4)',
    keys: Object.freeze(['macro1', 'macro2', 'macro3', 'macro4']),
  }),
  Object.freeze({
    id: 'transport',
    label: 'Transport & Navigation',
    keys: Object.freeze(['prevPres', 'nextPres', 'playPause']),
  }),
]);

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function normalizeBindingEntry(raw, fallback) {
  const type = raw?.type === 'cc' || raw?.type === 'note' ? raw.type : fallback.type;
  const rawNum = Number(raw?.num);
  const num = Number.isFinite(rawNum)
    ? Math.min(127, Math.max(0, Math.round(rawNum)))
    : fallback.num;
  return {
    type,
    num,
    label: fallback.label,
    toggle: Boolean(fallback.toggle),
  };
}

export class SonoraMidiController {
  constructor(savedBindings = null) {
    this.supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
    this.access = null;
    this.enabled = false;
    this.inputs = [];
    this.learnModeActive = false;
    this.learningTarget = null; // key in bindings currently awaiting MIDI Learn
    this.lastActivity = '';
    this.bindings = {};

    for (const [k, def] of Object.entries(DEFAULT_MIDI_MAP)) {
      const saved = savedBindings && typeof savedBindings === 'object' && hasOwn(savedBindings, k)
        ? savedBindings[k]
        : null;
      this.bindings[k] = normalizeBindingEntry(saved, def);
    }

    // Track per-channel CC release states across all 16 MIDI channels (16 * 128)
    // so holding a pad doesn't double-fire or collide across channels.
    this._ccDown = new Uint8Array(16 * 128);

    this.onAction = null;        // (targetKey, normValue0to1) => void
    this.onStateChange = null;   // () => void
    this.onLearnComplete = null; // (targetKey, binding) => void
  }

  async enable() {
    if (!this.supported) {
      return { ok: false, reason: 'Web MIDI API is unsupported in this browser' };
    }
    if (this.access) {
      this._refreshInputs();
      this.enabled = true;
      this.onStateChange?.();
      return { ok: true, count: this.inputs.length };
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.enabled = true;
      this.access.onstatechange = () => {
        this._refreshInputs();
        this.onStateChange?.();
      };
      this._refreshInputs();
      this.onStateChange?.();
      return { ok: true, count: this.inputs.length };
    } catch {
      this.enabled = false;
      return { ok: false, reason: 'MIDI access permission denied or unavailable' };
    }
  }

  disable() {
    if (this.access) {
      for (const inp of this.access.inputs.values()) {
        inp.onmidimessage = null;
      }
    }
    this.enabled = false;
    this.learnModeActive = false;
    this.learningTarget = null;
    this._ccDown.fill(0);
    this.onStateChange?.();
  }

  setLearnMode(on) {
    this.learnModeActive = Boolean(on);
    if (!this.learnModeActive) {
      this.learningTarget = null;
    }
    this.onStateChange?.();
    return this.learnModeActive;
  }

  armTarget(targetKey) {
    if (!targetKey || !hasOwn(this.bindings, targetKey)) return false;
    this.learningTarget = targetKey;
    this.onStateChange?.();
    return true;
  }

  startLearn(targetKey) {
    if (!targetKey || !hasOwn(this.bindings, targetKey)) return false;
    this.learningTarget = this.learningTarget === targetKey ? null : targetKey;
    this.onStateChange?.();
    return Boolean(this.learningTarget);
  }

  cancelLearn() {
    if (this.learningTarget) {
      this.learningTarget = null;
      this.onStateChange?.();
    }
  }

  resetDefaults() {
    for (const [k, def] of Object.entries(DEFAULT_MIDI_MAP)) {
      this.bindings[k].type = def.type;
      this.bindings[k].num = def.num;
    }
    this.learningTarget = null;
    this._ccDown.fill(0);
    this.onStateChange?.();
  }

  importBindings(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return 0;
    let applied = 0;
    for (const [k, raw] of Object.entries(obj)) {
      if (!hasOwn(DEFAULT_MIDI_MAP, k) || !raw || typeof raw !== 'object') continue;
      if (raw.type !== 'cc' && raw.type !== 'note') continue;
      const rawNum = Number(raw.num);
      if (!Number.isFinite(rawNum)) continue;
      this.bindings[k] = normalizeBindingEntry(raw, DEFAULT_MIDI_MAP[k]);
      applied++;
    }
    this._ccDown.fill(0);
    if (applied > 0) this.onStateChange?.();
    return applied;
  }

  exportBindings() {
    const out = {};
    for (const [k, b] of Object.entries(this.bindings)) {
      out[k] = { type: b.type, num: b.num };
    }
    return out;
  }

  injectMessage(dataBytes) {
    if (!dataBytes || typeof dataBytes.length !== 'number' || dataBytes.length < 2) {
      return false;
    }
    return this._handleMessage({ data: dataBytes }, true);
  }

  _refreshInputs() {
    this.inputs = [];
    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      this.inputs.push({
        id: input.id,
        name: input.name || 'MIDI Controller',
        manufacturer: input.manufacturer || '',
      });
      input.onmidimessage = (ev) => this._handleMessage(ev, false);
    }
  }

  _handleMessage(ev, bypassEnabledCheck = false) {
    if ((!bypassEnabledCheck && !this.enabled) || !ev || !ev.data || ev.data.length < 2) {
      return false;
    }
    const statusByte = ev.data[0] & 0xff;
    // Ignore System Common / Real-Time messages (0xF0..0xFF)
    if (statusByte >= 0xf0) return false;
    const status = statusByte & 0xf0;
    const channel = statusByte & 0x0f;
    const d1 = ev.data[1] & 0x7f;
    const d2 = ev.data.length > 2 ? (ev.data[2] & 0x7f) : 0;

    let msgType = '';
    if (status === 0xb0) msgType = 'cc';
    else if (status === 0x90 && d2 > 0) msgType = 'note';
    else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      return false;
    } else {
      return false;
    }

    const ccSlot = (channel << 7) | d1;
    this.lastActivity = `CH${channel + 1} ${msgType.toUpperCase()} ${d1} (${d2})`;

    // Handle active MIDI Learn capture
    if (this.learningTarget) {
      const key = this.learningTarget;
      const b = hasOwn(this.bindings, key) ? this.bindings[key] : null;
      if (b) {
        // For toggle actions, ignore CC release (0) during learn
        if (msgType === 'cc' && b.toggle && d2 === 0) return false;
        b.type = msgType;
        b.num = d1;
        if (msgType === 'cc') this._ccDown[ccSlot] = d2 >= 64 ? 1 : 0;
        this.learningTarget = null;
        this.onLearnComplete?.(key, b);
        this.onStateChange?.();
        return true;
      }
      return false;
    }

    // Hoist per-channel CC rising-edge state outside loop so shared bindings fire deterministically
    const wasDown = msgType === 'cc' ? this._ccDown[ccSlot] : 0;
    const isDown = msgType === 'cc' ? (d2 >= 64 ? 1 : 0) : 1;
    if (msgType === 'cc') this._ccDown[ccSlot] = isDown;

    // Dispatch to bound Sonora controls
    const norm = d2 / 127;
    for (const [key, b] of Object.entries(this.bindings)) {
      if (b.type === msgType && b.num === d1) {
        if (b.toggle) {
          if (msgType === 'note' || (isDown && !wasDown)) {
            this.onAction?.(key, 1);
          }
        } else {
          this.onAction?.(key, norm);
        }
      }
    }
    return true;
  }
}
