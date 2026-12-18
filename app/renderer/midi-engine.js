// Sonora — Web MIDI Hardware Controller Engine & Live MIDI Learn
// Connects physical USB/Bluetooth MIDI fader & knob surfaces (e.g., Korg nanoKONTROL,
// Akai APC/LPD8, Novation LaunchControl, Behringer X-Touch) directly to Sonora EQ bands,
// Master Volume, Bass Contour, Harmonic Air, Soundfield, Transport, and Preset Stepping.

export const DEFAULT_MIDI_MAP = {
  eq0:        { type: 'cc', num: 16, label: '60 Hz EQ Band 1' },
  eq1:        { type: 'cc', num: 17, label: '230 Hz EQ Band 2' },
  eq2:        { type: 'cc', num: 18, label: '910 Hz EQ Band 3' },
  eq3:        { type: 'cc', num: 19, label: '3.6 kHz EQ Band 4' },
  eq4:        { type: 'cc', num: 20, label: '12 kHz EQ Band 5' },
  volume:     { type: 'cc', num: 7,  label: 'Master Volume' },
  sfMix:      { type: 'cc', num: 91, label: 'Soundfield Wet Mix' },
  tapeDrive:  { type: 'cc', num: 71, label: 'Analog Tape Warmth' },
  stereoWidth:{ type: 'cc', num: 74, label: 'M/S Stereo Width' },
  dbfb:       { type: 'cc', num: 64, label: 'Toggle Bass Contour', toggle: true },
  dsee:       { type: 'cc', num: 65, label: 'Toggle Harmonic Air', toggle: true },
  sfCycle:    { type: 'cc', num: 66, label: 'Cycle Acoustic Space', toggle: true },
  masterAB:   { type: 'cc', num: 67, label: 'Master A/B Dry Compare', toggle: true },
  prevPres:   { type: 'cc', num: 58, label: 'Previous Visual', toggle: true },
  nextPres:   { type: 'cc', num: 59, label: 'Next Visual', toggle: true },
  playPause:  { type: 'cc', num: 41, label: 'Play / Pause', toggle: true },
};

export class SonoraMidiController {
  constructor(savedBindings = null) {
    this.supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
    this.access = null;
    this.enabled = false;
    this.inputs = [];
    this.learningTarget = null; // key in bindings currently awaiting MIDI Learn
    this.lastActivity = '';
    this.bindings = {};

    for (const [k, def] of Object.entries(DEFAULT_MIDI_MAP)) {
      const saved = savedBindings && savedBindings[k];
      this.bindings[k] = {
        type: saved?.type || def.type,
        num: typeof saved?.num === 'number' ? saved.num : def.num,
        label: def.label,
        toggle: !!def.toggle,
      };
    }

    // Track button release states for toggle CCs so holding a pad doesn't double-fire
    this._ccDown = new Uint8Array(128);

    this.onAction = null;       // (targetKey, normValue0to1) => void
    this.onStateChange = null;  // () => void
    this.onLearnComplete = null;// (targetKey, binding) => void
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
    this.learningTarget = null;
    this.onStateChange?.();
  }

  startLearn(targetKey) {
    if (!this.bindings[targetKey]) return false;
    this.learningTarget = this.learningTarget === targetKey ? null : targetKey;
    this.onStateChange?.();
    return !!this.learningTarget;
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
    this.onStateChange?.();
  }

  exportBindings() {
    const out = {};
    for (const [k, b] of Object.entries(this.bindings)) {
      out[k] = { type: b.type, num: b.num };
    }
    return out;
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
      input.onmidimessage = (ev) => this._handleMessage(ev);
    }
  }

  _handleMessage(ev) {
    if (!this.enabled || !ev.data || ev.data.length < 2) return;
    // Ignore System Common / Real-Time messages (0xF0..0xFF)
    if (ev.data[0] >= 0xf0) return;
    const status = ev.data[0] & 0xf0;
    const d1 = ev.data[1] & 0x7f;
    const d2 = ev.data.length > 2 ? (ev.data[2] & 0x7f) : 0;

    let msgType = '';
    if (status === 0xb0) msgType = 'cc';
    else if (status === 0x90 && d2 > 0) msgType = 'note';
    else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      return;
    } else {
      return;
    }

    this.lastActivity = `${msgType.toUpperCase()} ${d1} (${d2})`;

    // Handle active MIDI Learn capture
    if (this.learningTarget) {
      const key = this.learningTarget;
      const b = this.bindings[key];
      if (b) {
        // For toggle actions, ignore CC release (0) during learn
        if (msgType === 'cc' && b.toggle && d2 === 0) return;
        b.type = msgType;
        b.num = d1;
        if (msgType === 'cc') this._ccDown[d1] = d2 >= 64 ? 1 : 0;
        this.learningTarget = null;
        this.onLearnComplete?.(key, b);
        this.onStateChange?.();
      }
      return;
    }

    // Hoist CC rising-edge state outside loop so shared bindings fire deterministically
    const wasDown = msgType === 'cc' ? this._ccDown[d1] : 0;
    const isDown = msgType === 'cc' ? (d2 >= 64 ? 1 : 0) : 1;
    if (msgType === 'cc') this._ccDown[d1] = isDown;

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
  }
}
