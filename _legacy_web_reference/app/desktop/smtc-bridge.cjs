'use strict';

const { execFile } = require('node:child_process');

const FALLBACK_TINT_RGB = [56, 189, 248];
const FALLBACK_TINT_HEX = '#38bdf8';

const SMTC_POWERSHELL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  'try {',
  '  Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  '  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {',
  "    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'",
  '  })[0]',
  '  function Await-Op($op, [Type]$resultType) {',
  '    $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))',
  '    $task.Wait(1500) | Out-Null',
  "    if (-not $task.IsCompleted) { throw 'WinRT timeout' }",
  '    return $task.Result',
  '  }',
  '  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null',
  '  $mgr = Await-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])',
  '  $session = $mgr.GetCurrentSession()',
  '  if (-not $session) { Write-Output \'{"active":false}\'; exit 0 }',
  '  $props = Await-Op ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])',
  '  $info = $session.GetPlaybackInfo()',
  "  $thumbB64 = ''",
  '  if ($props.Thumbnail) {',
  '    try {',
  '      [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null',
  '      [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null',
  '      $stream = Await-Op ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])',
  '      if ($stream -and $stream.Size -gt 0 -and $stream.Size -le 262144) {',
  '        $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))',
  '        $bytesLoaded = Await-Op ($reader.LoadAsync([uint32]$stream.Size)) ([uint32])',
  '        $bytes = New-Object byte[] $bytesLoaded',
  '        $reader.ReadBytes($bytes)',
  '        $thumbB64 = [Convert]::ToBase64String($bytes)',
  '        $reader.Dispose()',
  '      }',
  '      if ($stream) { $stream.Dispose() }',
  "    } catch { $thumbB64 = '' }",
  '  }',
  "  $status = if ($info -and $info.PlaybackStatus) { $info.PlaybackStatus.ToString() } else { 'Unknown' }",
  '  $payload = [ordered]@{',
  '    active = $true',
  '    title = [string]$props.Title',
  '    artist = [string]$props.Artist',
  '    album = [string]$props.AlbumTitle',
  '    playbackStatus = $status',
  '    sourceAppId = [string]$session.SourceAppUserModelId',
  '    thumbnailBase64 = $thumbB64',
  '  }',
  '  Write-Output ($payload | ConvertTo-Json -Compress)',
  '} catch {',
  '  Write-Output \'{"active":false}\'',
  '}',
].join('\n');

function createInactivePayload() {
  return {
    active: false,
    title: '',
    artist: '',
    album: '',
    playbackStatus: 'Closed',
    sourceAppId: '',
    thumbnailBase64: '',
  };
}

function stripDataUrlPrefix(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const commaIdx = trimmed.indexOf(',');
  if (/^data:[^;]+;base64,/i.test(trimmed) && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function normalizeSmtcObject(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return createInactivePayload();
  }
  const title = typeof parsed.title === 'string' ? parsed.title.trim() : '';
  const artist = typeof parsed.artist === 'string' ? parsed.artist.trim() : '';
  const album = typeof parsed.album === 'string' ? parsed.album.trim() : '';
  const sourceAppId = typeof parsed.sourceAppId === 'string' ? parsed.sourceAppId.trim() : '';
  const thumbnailBase64 = stripDataUrlPrefix(parsed.thumbnailBase64);
  const rawStatus = typeof parsed.playbackStatus === 'string' ? parsed.playbackStatus.trim() : '';
  const hasMetadata = Boolean(title || artist || album);
  const active = typeof parsed.active === 'boolean' ? parsed.active : hasMetadata;
  const playbackStatus = rawStatus || (active ? 'Playing' : 'Closed');

  return {
    active,
    title,
    artist,
    album,
    playbackStatus,
    sourceAppId,
    thumbnailBase64,
  };
}

function parseSmtcJsonPayload(rawText) {
  if (typeof rawText !== 'string') return createInactivePayload();
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  if (!clean) return createInactivePayload();
  try {
    const parsed = JSON.parse(clean);
    return normalizeSmtcObject(parsed);
  } catch {
    return createInactivePayload();
  }
}

function clampByte(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(255, Math.max(0, Math.round(v)));
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    clampByte(r).toString(16).padStart(2, '0') +
    clampByte(g).toString(16).padStart(2, '0') +
    clampByte(b).toString(16).padStart(2, '0')
  );
}

function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function computeHueBin(r, g, b, max, min, numBins) {
  const delta = max - min;
  if (delta <= 0) return 0;
  let h;
  if (max === r) {
    h = ((g - b) / delta) % 6;
  } else if (max === g) {
    h = (b - r) / delta + 2;
  } else {
    h = (r - g) / delta + 4;
  }
  if (h < 0) h += 6;
  const idx = Math.floor((h / 6) * numBins);
  return idx >= numBins ? numBins - 1 : idx;
}

function extractDominantTintFromRgba(rgbaBuffer, width, height) {
  const fallback = () => ({
    tintHex: FALLBACK_TINT_HEX,
    rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
  });

  if (!rgbaBuffer || typeof rgbaBuffer.length !== 'number' || rgbaBuffer.length < 4) {
    return fallback();
  }

  const maxPixelsFromBuf = Math.floor(rgbaBuffer.length / 4);
  let pixelCount = maxPixelsFromBuf;
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    pixelCount = Math.min(maxPixelsFromBuf, Math.floor(width) * Math.floor(height));
  }
  if (pixelCount <= 0) return fallback();

  const NUM_BINS = 24;
  const binWeight = new Float64Array(NUM_BINS);
  const binR = new Float64Array(NUM_BINS);
  const binG = new Float64Array(NUM_BINS);
  const binB = new Float64Array(NUM_BINS);

  let midWeight = 0;
  let midR = 0;
  let midG = 0;
  let midB = 0;

  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const r = rgbaBuffer[off];
    const g = rgbaBuffer[off + 1];
    const b = rgbaBuffer[off + 2];
    const a = rgbaBuffer[off + 3];
    if (a < 64) continue;

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (luma < 24 || luma > 235) continue;

    const alphaW = a / 255;
    midWeight += alphaW;
    midR += r * alphaW;
    midG += g * alphaW;
    midB += b * alphaW;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max > 0 ? (max - min) / max : 0;
    if (sat < 0.18) continue;

    // Emphasize vivid mid-luminance hues while preventing muddy cross-hue averaging
    const lumaDist = Math.abs(luma - 132) / 116;
    const lumaW = Math.max(0.15, Math.min(1, 1 - lumaDist * 0.85));
    const w = sat * sat * lumaW * alphaW;
    const bin = computeHueBin(r, g, b, max, min, NUM_BINS);

    binWeight[bin] += w;
    binR[bin] += r * w;
    binG[bin] += g * w;
    binB[bin] += b * w;
  }

  let bestBin = -1;
  let bestWeight = 0;
  for (let b = 0; b < NUM_BINS; b++) {
    if (binWeight[b] > bestWeight) {
      bestWeight = binWeight[b];
      bestBin = b;
    }
  }

  if (bestBin !== -1 && bestWeight > 0) {
    const rgb = [
      clampByte(binR[bestBin] / bestWeight),
      clampByte(binG[bestBin] / bestWeight),
      clampByte(binB[bestBin] / bestWeight),
    ];
    return { tintHex: rgbToHex(rgb[0], rgb[1], rgb[2]), rgb };
  }

  if (midWeight > 0) {
    const rgb = [
      clampByte(midR / midWeight),
      clampByte(midG / midWeight),
      clampByte(midB / midWeight),
    ];
    return { tintHex: rgbToHex(rgb[0], rgb[1], rgb[2]), rgb };
  }

  return fallback();
}

function buildSignature(state) {
  return `${state.title}|${state.artist}|${state.album}|${state.playbackStatus}|${state.tintHex}`;
}

function createSmtcBridge({
  platform = process.platform,
  execFileFn = null,
  nativeImageMod = null,
  pollIntervalMs = 2500,
  onUpdate = null,
} = {}) {
  const supported = platform === 'win32' || typeof execFileFn === 'function';
  const runExec = typeof execFileFn === 'function' ? execFileFn : (platform === 'win32' ? execFile : null);
  const safeIntervalMs = Math.max(250, Number(pollIntervalMs) || 2500);

  let timer = null;
  let inFlightPromise = null;

  let state = {
    supported,
    ...createInactivePayload(),
    tintHex: FALLBACK_TINT_HEX,
    tintRgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
    updatedAt: 0,
  };
  let lastSignature = buildSignature(state);

  function cloneState() {
    return {
      ...state,
      tintRgb: [state.tintRgb[0], state.tintRgb[1], state.tintRgb[2]],
    };
  }

  function decodeThumbnailTint(thumbnailBase64) {
    if (!thumbnailBase64 || !nativeImageMod || typeof nativeImageMod.createFromBuffer !== 'function') {
      return {
        tintHex: FALLBACK_TINT_HEX,
        rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
      };
    }
    try {
      const clean = stripDataUrlPrefix(thumbnailBase64);
      if (!clean) {
        return {
          tintHex: FALLBACK_TINT_HEX,
          rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
        };
      }
      const img = nativeImageMod.createFromBuffer(Buffer.from(clean, 'base64'));
      if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) {
        return {
          tintHex: FALLBACK_TINT_HEX,
          rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
        };
      }
      const resized = typeof img.resize === 'function' ? img.resize({ width: 32, height: 32 }) : img;
      const bgra = typeof resized.toBitmap === 'function' ? resized.toBitmap() : null;
      if (!bgra || bgra.length < 4) {
        return {
          tintHex: FALLBACK_TINT_HEX,
          rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
        };
      }
      const size = typeof resized.getSize === 'function' ? resized.getSize() : { width: 32, height: 32 };
      const rgba = Buffer.allocUnsafe(bgra.length);
      for (let i = 0; i + 3 < bgra.length; i += 4) {
        rgba[i] = bgra[i + 2];
        rgba[i + 1] = bgra[i + 1];
        rgba[i + 2] = bgra[i];
        rgba[i + 3] = bgra[i + 3];
      }
      return extractDominantTintFromRgba(rgba, size.width || 32, size.height || 32);
    } catch {
      return {
        tintHex: FALLBACK_TINT_HEX,
        rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
      };
    }
  }

  function applyNextPayload(normalized, explicitTintHex = null) {
    let tint;
    if (normalized.active && normalized.thumbnailBase64) {
      tint = decodeThumbnailTint(normalized.thumbnailBase64);
    } else if (normalized.active && explicitTintHex && hexToRgb(explicitTintHex)) {
      const rgb = hexToRgb(explicitTintHex);
      tint = { tintHex: rgbToHex(rgb[0], rgb[1], rgb[2]), rgb };
    } else {
      tint = {
        tintHex: FALLBACK_TINT_HEX,
        rgb: [FALLBACK_TINT_RGB[0], FALLBACK_TINT_RGB[1], FALLBACK_TINT_RGB[2]],
      };
    }

    const candidate = {
      supported,
      ...normalized,
      tintHex: tint.tintHex,
      tintRgb: tint.rgb,
      updatedAt: Date.now(),
    };

    const nextSig = buildSignature(candidate);
    if (nextSig !== lastSignature) {
      lastSignature = nextSig;
      state = candidate;
      if (typeof onUpdate === 'function') {
        try {
          onUpdate(cloneState());
        } catch {}
      }
    }
    return cloneState();
  }

  function pollNow() {
    if (!supported || !runExec) {
      return Promise.resolve(cloneState());
    }
    if (inFlightPromise) {
      return inFlightPromise;
    }

    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      SMTC_POWERSHELL_SCRIPT,
    ];

    inFlightPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (res) => {
        if (settled) return;
        settled = true;
        inFlightPromise = null;
        resolve(res);
      };

      try {
        runExec(
          'powershell.exe',
          args,
          { windowsHide: true, timeout: 2000, maxBuffer: 2 * 1024 * 1024 },
          (err, stdout) => {
            if (err && !stdout) {
              finish(cloneState());
              return;
            }
            const parsed = parseSmtcJsonPayload(typeof stdout === 'string' ? stdout : String(stdout || ''));
            finish(applyNextPayload(parsed));
          }
        );
      } catch {
        finish(cloneState());
      }
    });

    return inFlightPromise;
  }

  function start() {
    if (!supported || timer) return false;
    pollNow().catch(() => {});
    timer = setInterval(() => {
      pollNow().catch(() => {});
    }, safeIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    return true;
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function getState() {
    return cloneState();
  }

  function setMockMedia(payload) {
    if (!payload) {
      return applyNextPayload(createInactivePayload());
    }
    const normalized = typeof payload === 'string'
      ? parseSmtcJsonPayload(payload)
      : normalizeSmtcObject(payload);
    const explicitTintHex = typeof payload === 'object' && typeof payload.tintHex === 'string'
      ? payload.tintHex
      : null;
    return applyNextPayload(normalized, explicitTintHex);
  }

  return {
    supported,
    start,
    stop,
    pollNow,
    getState,
    setMockMedia,
  };
}

module.exports = {
  parseSmtcJsonPayload,
  extractDominantTintFromRgba,
  SMTC_POWERSHELL_SCRIPT,
  createSmtcBridge,
};
