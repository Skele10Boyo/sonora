// Sonora — Post-Limiter Wet-Audio 60 FPS Video Loop Recorder
// Captures canvas video tracks together with live processed post-limiter stereo audio
// (Soundfield reverb + Pro-Q + AutoEQ + DBFB + Limiter). Pure helpers are Node-testable.
// Named ES exports ONLY (compatible with app/build-preview.mjs).

const PREFERRED_MIME_TYPES = Object.freeze([
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm',
]);

export function selectSupportedCaptureMimeType(isTypeSupportedFn) {
  const probe = typeof isTypeSupportedFn === 'function'
    ? isTypeSupportedFn
    : (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (t) => MediaRecorder.isTypeSupported(t)
      : null);

  if (!probe) return 'video/webm';

  for (let i = 0; i < PREFERRED_MIME_TYPES.length; i++) {
    const candidate = PREFERRED_MIME_TYPES[i];
    try {
      if (probe(candidate)) return candidate;
    } catch {
      // Ignore probe errors and continue fallback order
    }
  }
  return 'video/webm';
}

export function assembleWetCaptureTracks(videoStream, wetAudioStream) {
  const tracks = [];
  const seen = new Set();

  const append = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const tr = list[i];
      if (!tr || seen.has(tr)) continue;
      seen.add(tr);
      tracks.push(tr);
    }
  };

  if (videoStream && typeof videoStream.getVideoTracks === 'function') {
    append(videoStream.getVideoTracks());
  }
  if (wetAudioStream && typeof wetAudioStream.getAudioTracks === 'function') {
    append(wetAudioStream.getAudioTracks());
  }
  return tracks;
}

function buildCaptureFilename(prefix, mimeType, overrideName) {
  const ext = String(mimeType || '').toLowerCase().includes('mp4') ? '.mp4' : '.webm';
  if (overrideName) {
    return /\.(webm|mp4)$/i.test(overrideName) ? overrideName : `${overrideName}${ext}`;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${prefix || 'sonora-loop'}-${stamp}${ext}`;
}

export class WetCaptureRecorder {
  constructor({
    canvas = null,
    audioEngine = null,
    inlineDsp = null,
    fps = 60,
    videoBitsPerSecond = 12_000_000,
    audioBitsPerSecond = 256_000,
    mimeType = '',
    onTick = null,
    onStop = null,
    onError = null,
  } = {}) {
    this.canvas = canvas || null;
    this.audioEngine = audioEngine || null;
    this.inlineDsp = inlineDsp || null;
    this.fps = Math.max(1, Math.min(240, Number(fps) || 60));
    this.videoBitsPerSecond = Math.max(250_000, Number(videoBitsPerSecond) || 12_000_000);
    this.audioBitsPerSecond = Math.max(32_000, Number(audioBitsPerSecond) || 256_000);
    this.preferredMimeType = String(mimeType || '').trim();

    this.onTick = typeof onTick === 'function' ? onTick : null;
    this.onStop = typeof onStop === 'function' ? onStop : null;
    this.onError = typeof onError === 'function' ? onError : null;

    this.recording = false;
    this.mimeType = '';
    this.loopSec = 0;
    this.elapsedSec = 0;

    this._recorder = null;
    this._videoStream = null;
    this._combinedStream = null;
    this._chunks = [];
    this._tickTimer = null;
    this._stopTimer = null;
    this._startedAtMs = 0;
    this._activeFilename = '';
    this._activePrefix = 'sonora-loop';
    this._finalized = false;
    this._disposed = false;
  }

  isRecording() {
    return this.recording;
  }

  _clearTimers() {
    if (this._tickTimer !== null) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
    if (this._stopTimer !== null) {
      clearTimeout(this._stopTimer);
      this._stopTimer = null;
    }
  }

  _cleanupMediaAndTap() {
    this._clearTimers();
    if (this._videoStream && typeof this._videoStream.getVideoTracks === 'function') {
      const vTracks = this._videoStream.getVideoTracks();
      for (let i = 0; i < vTracks.length; i++) {
        try { vTracks[i].stop(); } catch {}
      }
    }
    // Detach the wet audio tap without stopping MediaStreamDestination's owned audio track
    try { this.audioEngine?.setRecordTap?.(false); } catch {}
    try { this.inlineDsp?.setWetCaptureTapEnabled?.(false); } catch {}

    this._videoStream = null;
    this._combinedStream = null;
    this._recorder = null;
  }

  _resolveWetAudioStream() {
    const inlineStream = this.inlineDsp?.getWetCaptureStream?.();
    if (inlineStream) return inlineStream;
    const engineWet = this.audioEngine?.getWetCaptureStream?.();
    if (engineWet) return engineWet;
    return this.audioEngine?.recordDest?.stream || null;
  }

  start({
    canvas = null,
    loopSec = 0,
    fps = this.fps,
    filename = '',
    filenamePrefix = 'sonora-loop',
  } = {}) {
    if (this._disposed || this.recording) return false;
    const targetCanvas = canvas || this.canvas;
    if (!targetCanvas || typeof targetCanvas.captureStream !== 'function') {
      const err = new Error('WetCaptureRecorder requires a canvas supporting captureStream().');
      this.onError?.(err);
      return false;
    }
    if (typeof MediaRecorder === 'undefined') {
      const err = new Error('MediaRecorder is not available in this environment.');
      this.onError?.(err);
      return false;
    }

    this._finalized = false;
    this._chunks = [];
    this._activeFilename = String(filename || '').trim();
    this._activePrefix = String(filenamePrefix || 'sonora-loop').trim();
    const targetFps = Math.max(1, Math.min(240, Number(fps) || this.fps));
    const parsedLoop = Number(loopSec);
    this.loopSec = Number.isFinite(parsedLoop) && parsedLoop > 0 ? parsedLoop : 0;
    this.elapsedSec = 0;

    try {
      this.audioEngine?.setRecordTap?.(true);
      this.inlineDsp?.setWetCaptureTapEnabled?.(true);

      const videoStream = targetCanvas.captureStream(targetFps);
      const wetAudioStream = this._resolveWetAudioStream();
      const tracks = assembleWetCaptureTracks(videoStream, wetAudioStream);
      if (!tracks.length) {
        throw new Error('No video or audio tracks available for wet capture.');
      }

      const combinedStream = new MediaStream(tracks);
      const chosenMime = this.preferredMimeType || selectSupportedCaptureMimeType();
      let recorder = null;
      try {
        recorder = new MediaRecorder(combinedStream, {
          mimeType: chosenMime,
          videoBitsPerSecond: this.videoBitsPerSecond,
          audioBitsPerSecond: this.audioBitsPerSecond,
        });
      } catch {
        recorder = new MediaRecorder(combinedStream, {
          videoBitsPerSecond: this.videoBitsPerSecond,
          audioBitsPerSecond: this.audioBitsPerSecond,
        });
      }

      this._videoStream = videoStream;
      this._combinedStream = combinedStream;
      this._recorder = recorder;
      this.mimeType = recorder.mimeType || chosenMime || 'video/webm';
      this._startedAtMs = Date.now();
      this.recording = true;

      recorder.ondataavailable = (ev) => {
        if (ev && ev.data && ev.data.size > 0) {
          this._chunks.push(ev.data);
        }
      };

      recorder.onerror = (ev) => {
        if (this._finalized) return;
        this._finalized = true;
        this.recording = false;
        this._cleanupMediaAndTap();
        this._chunks = [];
        const err = ev?.error || (ev instanceof Error ? ev : new Error('MediaRecorder capture failed.'));
        this.onError?.(err);
      };

      recorder.onstop = () => {
        if (this._finalized) return;
        this._finalized = true;
        const durationSec = Math.max(0, (Date.now() - this._startedAtMs) / 1000);
        const actualMime = recorder.mimeType || this.mimeType || 'video/webm';
        const blob = typeof Blob !== 'undefined' ? new Blob(this._chunks, { type: actualMime }) : null;
        const resolvedName = buildCaptureFilename(this._activePrefix, actualMime, this._activeFilename);
        this.recording = false;
        this.elapsedSec = durationSec;
        this._cleanupMediaAndTap();
        this._chunks = [];
        this.onStop?.({
          blob,
          mimeType: actualMime,
          filename: resolvedName,
          durationSec,
        });
      };

      recorder.start(100);

      this._tickTimer = setInterval(() => {
        if (!this.recording) return;
        this.elapsedSec = Math.max(0, (Date.now() - this._startedAtMs) / 1000);
        this.onTick?.(this.elapsedSec, this.loopSec);
      }, 100);

      if (this.loopSec > 0) {
        this._stopTimer = setTimeout(() => {
          this.stop();
        }, Math.round(this.loopSec * 1000));
      }

      this.onTick?.(0, this.loopSec);
      return true;
    } catch (err) {
      this._finalized = true;
      this.recording = false;
      this._cleanupMediaAndTap();
      this._chunks = [];
      this.onError?.(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  }

  stop() {
    this._clearTimers();
    const rec = this._recorder;
    if (!rec || rec.state === 'inactive') {
      if (this.recording) {
        this.recording = false;
        this._cleanupMediaAndTap();
      }
      return false;
    }
    try {
      rec.stop();
      return true;
    } catch (err) {
      this._finalized = true;
      this.recording = false;
      this._cleanupMediaAndTap();
      this._chunks = [];
      this.onError?.(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  }

  dispose() {
    this._disposed = true;
    this._clearTimers();
    const rec = this._recorder;
    this._finalized = true;
    this.recording = false;
    if (rec && rec.state !== 'inactive') {
      try { rec.ondataavailable = null; } catch {}
      try { rec.onerror = null; } catch {}
      try { rec.onstop = null; } catch {}
      try { rec.stop(); } catch {}
    }
    this._cleanupMediaAndTap();
    this._chunks = [];
    this.onTick = null;
    this.onStop = null;
    this.onError = null;
  }
}
