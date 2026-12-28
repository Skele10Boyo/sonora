// Sonora — True-Stereo WAV Impulse Response Parser, Resampler & Normalizer
// Supports RIFF/WAVE PCM (8u/16s/24s/32s), IEEE Float (32f/64f), and WAVE_FORMAT_EXTENSIBLE (0xFFFE).
// Handles 1ch (mono), 2ch (stereo), and 4ch True-Stereo (LL, LR, RL, RR) impulses.
// Pure ES module with zero DOM dependencies so it runs identically in browser and Node.

const MAX_SUPPORTED_SAMPLE_RATE = 768000;
const MIN_SUPPORTED_SAMPLE_RATE = 4000;

// Standard trailing 14 bytes of KSDATAFORMAT_SUBTYPE_PCM / KSDATAFORMAT_SUBTYPE_IEEE_FLOAT GUID
const BASE_SUBFORMAT_TAIL = new Uint8Array([
  0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
]);

function readFourCC(view, offset) {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function toDataView(input) {
  if (input instanceof ArrayBuffer) {
    return new DataView(input);
  }
  if (ArrayBuffer.isView(input)) {
    return new DataView(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new Error('Expected ArrayBuffer or TypedArray containing WAV data.');
}

/**
 * Parse a RIFF/WAVE buffer into per-channel Float32Arrays in [-1, 1].
 * Supports PCM (8u/16s/24s/32s), IEEE Float (32f/64f), and WAVE_FORMAT_EXTENSIBLE (0xFFFE),
 * skipping metadata chunks (JUNK, LIST, bext, iXML, fact, smpl, etc.) with 2-byte word alignment.
 */
export function parseWavArrayBuffer(arrayBuffer) {
  const view = toDataView(arrayBuffer);
  if (view.byteLength < 12) {
    throw new Error(`Invalid WAV data: buffer too short (${view.byteLength} bytes).`);
  }

  const riff = readFourCC(view, 0);
  const wave = readFourCC(view, 8);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error(`Invalid WAV header: expected RIFF/WAVE, got "${riff}/${wave}".`);
  }

  let hasFmt = false;
  let hasData = false;
  let rawFormatTag = 0;
  let effectiveFormat = 0;
  let isExtensible = false;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let blockAlign = 0;
  let dataOffset = 0;
  let dataSize = 0;

  let offset = 12;
  const totalLen = view.byteLength;

  while (offset + 8 <= totalLen) {
    const chunkId = readFourCC(view, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;

    if (chunkSize > totalLen - dataStart) {
      throw new Error(`Corrupt WAV chunk "${chunkId}": declared ${chunkSize} bytes, only ${totalLen - dataStart} remaining.`);
    }

    if (chunkId === 'fmt ') {
      if (chunkSize < 16) {
        throw new Error(`Corrupt WAV "fmt " chunk: expected at least 16 bytes, got ${chunkSize}.`);
      }
      rawFormatTag = view.getUint16(dataStart, true);
      numChannels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      blockAlign = view.getUint16(dataStart + 12, true);
      bitsPerSample = view.getUint16(dataStart + 14, true);

      if (rawFormatTag === 0xfffe) {
        if (chunkSize < 40) {
          throw new Error(`Corrupt WAVE_FORMAT_EXTENSIBLE "fmt " chunk: expected >= 40 bytes, got ${chunkSize}.`);
        }
        isExtensible = true;
        const subFormatTag = view.getUint16(dataStart + 24, true);
        let tailOk = true;
        for (let i = 0; i < BASE_SUBFORMAT_TAIL.length; i++) {
          if (view.getUint8(dataStart + 26 + i) !== BASE_SUBFORMAT_TAIL[i]) {
            tailOk = false;
            break;
          }
        }
        if (!tailOk || (subFormatTag !== 1 && subFormatTag !== 3)) {
          throw new Error(`Unsupported WAVE_FORMAT_EXTENSIBLE sub-format tag: 0x${subFormatTag.toString(16)}.`);
        }
        effectiveFormat = subFormatTag;
      } else {
        effectiveFormat = rawFormatTag;
      }
      hasFmt = true;
    } else if (chunkId === 'data') {
      dataOffset = dataStart;
      dataSize = chunkSize;
      hasData = true;
    }

    // Chunks are padded to even byte boundaries per RIFF specification.
    const nextOffset = dataStart + chunkSize + (chunkSize & 1);
    if (nextOffset <= offset) {
      throw new Error(`Corrupt WAV chunk "${chunkId}": invalid chunk offset progression.`);
    }
    offset = nextOffset;
  }

  if (!hasFmt) {
    throw new Error('Invalid WAV file: missing "fmt " chunk.');
  }
  if (!hasData) {
    throw new Error('Invalid WAV file: missing "data" chunk.');
  }

  if (effectiveFormat !== 1 && effectiveFormat !== 3) {
    throw new Error(`Unsupported WAV format tag: ${rawFormatTag} (supported: PCM=1, IEEE Float=3, Extensible=0xFFFE).`);
  }
  if (effectiveFormat === 1 && bitsPerSample !== 8 && bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) {
    throw new Error(`Unsupported PCM bit depth: ${bitsPerSample}-bit (supported: 8, 16, 24, 32).`);
  }
  if (effectiveFormat === 3 && bitsPerSample !== 32 && bitsPerSample !== 64) {
    throw new Error(`Unsupported IEEE Float bit depth: ${bitsPerSample}-bit (supported: 32, 64).`);
  }
  if (numChannels !== 1 && numChannels !== 2 && numChannels !== 4) {
    throw new Error(`Unsupported WAV channel count: ${numChannels} (supported: 1 mono, 2 stereo, 4 true-stereo).`);
  }
  if (!Number.isFinite(sampleRate) || sampleRate < MIN_SUPPORTED_SAMPLE_RATE || sampleRate > MAX_SUPPORTED_SAMPLE_RATE) {
    throw new Error(`Unsupported WAV sample rate: ${sampleRate} Hz.`);
  }

  const bytesPerSample = bitsPerSample >> 3;
  const expectedBlockAlign = numChannels * bytesPerSample;
  const frameStride = blockAlign >= expectedBlockAlign ? blockAlign : expectedBlockAlign;
  const numFrames = Math.floor(dataSize / frameStride);
  if (numFrames <= 0) {
    throw new Error('Invalid WAV file: "data" chunk contains zero complete audio frames.');
  }

  const channels = new Array(numChannels);
  for (let c = 0; c < numChannels; c++) {
    channels[c] = new Float32Array(numFrames);
  }

  if (effectiveFormat === 1) {
    if (bitsPerSample === 8) {
      for (let i = 0; i < numFrames; i++) {
        const framePos = dataOffset + i * frameStride;
        for (let c = 0; c < numChannels; c++) {
          channels[c][i] = (view.getUint8(framePos + c) - 128) / 128;
        }
      }
    } else if (bitsPerSample === 16) {
      for (let i = 0; i < numFrames; i++) {
        const framePos = dataOffset + i * frameStride;
        for (let c = 0; c < numChannels; c++) {
          channels[c][i] = view.getInt16(framePos + c * 2, true) / 32768;
        }
      }
    } else if (bitsPerSample === 24) {
      for (let i = 0; i < numFrames; i++) {
        const framePos = dataOffset + i * frameStride;
        for (let c = 0; c < numChannels; c++) {
          const p = framePos + c * 3;
          let v = view.getUint8(p) | (view.getUint8(p + 1) << 8) | (view.getUint8(p + 2) << 16);
          if (v & 0x800000) v -= 0x1000000;
          channels[c][i] = v / 8388608;
        }
      }
    } else {
      // 32-bit signed integer PCM
      for (let i = 0; i < numFrames; i++) {
        const framePos = dataOffset + i * frameStride;
        for (let c = 0; c < numChannels; c++) {
          channels[c][i] = view.getInt32(framePos + c * 4, true) / 2147483648;
        }
      }
    }
  } else if (bitsPerSample === 32) {
    for (let i = 0; i < numFrames; i++) {
      const framePos = dataOffset + i * frameStride;
      for (let c = 0; c < numChannels; c++) {
        const s = view.getFloat32(framePos + c * 4, true);
        channels[c][i] = Number.isFinite(s) ? s : 0;
      }
    }
  } else {
    // 64-bit IEEE float
    for (let i = 0; i < numFrames; i++) {
      const framePos = dataOffset + i * frameStride;
      for (let c = 0; c < numChannels; c++) {
        const s = view.getFloat64(framePos + c * 8, true);
        channels[c][i] = Number.isFinite(s) ? s : 0;
      }
    }
  }

  return {
    channels,
    sampleRate,
    numChannels,
    numFrames,
    bitsPerSample,
    audioFormat: effectiveFormat,
    formatTag: rawFormatTag,
    isExtensible,
    durationSec: numFrames / sampleRate,
  };
}

/**
 * 4-point Hermite cubic (Catmull-Rom) resampler from srcRate to dstRate.
 */
export function resampleFloat32(channel, srcRate, dstRate) {
  if (!channel || channel.length === 0) return new Float32Array(0);
  const sRate = Number(srcRate);
  const dRate = Number(dstRate);
  if (!Number.isFinite(sRate) || !Number.isFinite(dRate) || sRate <= 0 || dRate <= 0) {
    throw new Error(`Invalid sample rates for resampling: ${srcRate} -> ${dstRate}.`);
  }

  const inLen = channel.length;
  if (Math.abs(sRate - dRate) < 1e-3) {
    const copy = new Float32Array(inLen);
    for (let i = 0; i < inLen; i++) {
      const v = channel[i];
      copy[i] = Number.isFinite(v) ? v : 0;
    }
    return copy;
  }

  const ratio = sRate / dRate;
  const outLen = Math.max(1, Math.round(inLen * (dRate / sRate)));
  const out = new Float32Array(outLen);
  const last = inLen - 1;

  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const t = pos - idx;

    const im1 = idx > 0 ? (idx - 1 <= last ? idx - 1 : last) : 0;
    const i0 = idx <= last ? idx : last;
    const i1 = idx + 1 <= last ? idx + 1 : last;
    const i2 = idx + 2 <= last ? idx + 2 : last;

    const xm1 = Number.isFinite(channel[im1]) ? channel[im1] : 0;
    const x0 = Number.isFinite(channel[i0]) ? channel[i0] : 0;
    const x1 = Number.isFinite(channel[i1]) ? channel[i1] : 0;
    const x2 = Number.isFinite(channel[i2]) ? channel[i2] : 0;

    const c0 = x0;
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    const y = ((c3 * t + c2) * t + c1) * t + c0;
    out[i] = Number.isFinite(y) ? y : 0;
  }

  return out;
}

/**
 * Estimate impulse RT60 (seconds) via Schroeder backward energy integration
 * using linear regression across the -5 dB to -25 dB segment (T20 * 3).
 */
export function estimateIrRt60Sec(channels, sampleRate) {
  const sr = Number(sampleRate);
  if (!Number.isFinite(sr) || sr <= 0) return 0;

  const list = Array.isArray(channels) ? channels : (channels ? [channels] : []);
  if (list.length === 0) return 0;

  let len = 0;
  for (let c = 0; c < list.length; c++) {
    if (list[c] && list[c].length > len) len = list[c].length;
  }
  if (len < 2) return 0;

  const energy = new Float64Array(len);
  for (let c = 0; c < list.length; c++) {
    const ch = list[c];
    if (!ch) continue;
    const chLen = ch.length;
    for (let i = 0; i < chLen; i++) {
      const s = ch[i];
      if (Number.isFinite(s)) energy[i] += s * s;
    }
  }

  // Backward Schroeder cumulative energy integration
  for (let i = len - 2; i >= 0; i--) {
    energy[i] += energy[i + 1];
  }

  const totalEnergy = energy[0];
  if (totalEnergy <= 1e-18) return 0;

  const invTotal = 1.0 / totalEnergy;
  let i5 = -1;
  let i25 = -1;
  for (let i = 0; i < len; i++) {
    const rel = energy[i] * invTotal;
    const db = rel > 1e-18 ? 10 * Math.log10(rel) : -180;
    if (i5 < 0 && db <= -5.0) i5 = i;
    if (i25 < 0 && db <= -25.0) {
      i25 = i;
      break;
    }
  }

  if (i5 < 0 || i25 <= i5) {
    return 0;
  }

  // Linear regression of dB(t) on [i5 .. i25] for robust T20 estimation
  let n = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  for (let i = i5; i <= i25; i++) {
    const x = i / sr;
    const rel = energy[i] * invTotal;
    const y = rel > 1e-18 ? 10 * Math.log10(rel) : -180;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumXY += x * y;
    n++;
  }

  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-18 || n < 2) {
    return ((i25 - i5) / sr) * 3.0;
  }

  const slopeDbPerSec = (n * sumXY - sumX * sumY) / denom;
  if (!Number.isFinite(slopeDbPerSec) || slopeDbPerSec >= -1e-4) {
    return ((i25 - i5) / sr) * 3.0;
  }

  const t20 = -20.0 / slopeDbPerSec;
  const rt60 = t20 * 3.0;
  return Number.isFinite(rt60) && rt60 > 0 ? rt60 : 0;
}

function removeDcOffsetInPlace(buf) {
  const n = buf.length;
  if (n < 2) return;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = buf[i];
    if (Number.isFinite(v)) sum += v;
  }
  const mean = sum / n;
  if (Math.abs(mean) < 1e-12) return;
  for (let i = 0; i < n; i++) {
    const v = buf[i];
    buf[i] = Number.isFinite(v) ? (v - mean) : 0;
  }
}

function applySafetyRampsInPlace(buf, sampleRate) {
  const n = buf.length;
  if (n < 2) return;

  // 0.5 ms onset safety ramp only when sample 0 exceeds 0.05 AND is not an isolated Dirac impulse.
  const abs0 = Math.abs(buf[0]);
  if (abs0 > 0.05) {
    let hasNeighborEnergy = false;
    const probeEnd = Math.min(n, 5);
    for (let i = 1; i < probeEnd; i++) {
      if (Math.abs(buf[i]) > abs0 * 0.02) {
        hasNeighborEnergy = true;
        break;
      }
    }
    if (hasNeighborEnergy) {
      const onsetLen = Math.min(Math.floor(n * 0.25), Math.max(2, Math.round(0.0005 * sampleRate)));
      for (let i = 0; i < onsetLen; i++) {
        const w = 0.5 * (1 - Math.cos((Math.PI * i) / onsetLen));
        buf[i] *= w;
      }
    }
  }

  // 12 ms raised-cosine tail fade-out to eliminate truncation clicks.
  const targetFade = Math.max(2, Math.round(0.012 * sampleRate));
  const fadeLen = n > targetFade * 2 ? targetFade : Math.min(targetFade, Math.floor(n * 0.25));
  if (fadeLen >= 2) {
    const start = n - fadeLen;
    const inv = 1 / (fadeLen - 1);
    for (let i = 0; i < fadeLen; i++) {
      buf[start + i] *= 0.5 * (1 + Math.cos(Math.PI * i * inv));
    }
  }
}

function synthesizeCrossChannel(src, sampleRate) {
  const n = src.length;
  const out = new Float32Array(n);
  const delay = Math.min(Math.max(1, n - 1), Math.round(0.007 * sampleRate));
  let lp = 0;
  const a = 1 - Math.exp((-2 * Math.PI * 5200) / Math.max(1000, sampleRate));
  for (let i = delay; i < n; i++) {
    lp += a * (src[i - delay] - lp);
    out[i] = -0.18 * lp;
  }
  return out;
}

/**
 * DC-remove, resample, clamp duration, apply safety ramps, map to 4-channel True-Stereo
 * (LL, LR, RL, RR), and peak / Parseval L2-energy normalize an impulse response.
 */
export function normalizeTrueStereoImpulse(
  parsed,
  {
    targetSampleRate = 48000,
    maxDurationSec = 8.0,
    targetPeak = 0.85,
    targetGain = undefined,
    targetRmsEnergy = undefined,
    synthesizeCrossTerms = false,
  } = {},
) {
  if (!parsed || !Array.isArray(parsed.channels) || parsed.channels.length === 0) {
    throw new Error('Invalid parsed IR object: expected { channels, sampleRate }.');
  }
  const srcRate = Number(parsed.sampleRate) || targetSampleRate;
  const dstRate = Math.max(MIN_SUPPORTED_SAMPLE_RATE, Math.min(MAX_SUPPORTED_SAMPLE_RATE, Math.round(Number(targetSampleRate) || 48000)));
  const maxFrames = Math.max(1, Math.floor(Math.max(0.01, Number(maxDurationSec) || 8.0) * dstRate));
  const rawChCount = parsed.channels.length;
  const effTargetGain = Number.isFinite(Number(targetGain))
    ? Math.max(0, Number(targetGain))
    : (Number.isFinite(Number(targetRmsEnergy)) ? Math.max(0, Number(targetRmsEnergy)) : 0.5);

  const processed = new Array(rawChCount);
  let minLen = maxFrames;
  for (let c = 0; c < rawChCount; c++) {
    const src = parsed.channels[c];
    const dcFree = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      dcFree[i] = Number.isFinite(src[i]) ? src[i] : 0;
    }
    removeDcOffsetInPlace(dcFree);
    const resampled = resampleFloat32(dcFree, srcRate, dstRate);
    const capped = resampled.length > maxFrames ? resampled.slice(0, maxFrames) : resampled;
    applySafetyRampsInPlace(capped, dstRate);
    processed[c] = capped;
    if (capped.length < minLen) minLen = capped.length;
  }

  const len = Math.max(1, minLen);
  const trim = (arr) => (arr.length === len ? arr : arr.slice(0, len));

  let ll;
  let lr;
  let rl;
  let rr;
  let isTrueStereo4Ch = false;

  if (rawChCount === 1) {
    const c0 = trim(processed[0]);
    ll = c0.slice();
    rr = c0.slice();
    lr = new Float32Array(len);
    rl = new Float32Array(len);
  } else if (rawChCount === 2) {
    ll = trim(processed[0]);
    rr = trim(processed[1]);
    if (synthesizeCrossTerms) {
      lr = synthesizeCrossChannel(ll, dstRate);
      rl = synthesizeCrossChannel(rr, dstRate);
    } else {
      lr = new Float32Array(len);
      rl = new Float32Array(len);
    }
  } else if (rawChCount >= 4) {
    ll = trim(processed[0]);
    lr = trim(processed[1]);
    rl = trim(processed[2]);
    rr = trim(processed[3]);
    isTrueStereo4Ch = true;
  } else {
    throw new Error(`Unsupported IR channel count: ${rawChCount} (expected 1, 2, or 4).`);
  }

  let maxPeak = 0;
  let sumSqTotal = 0;
  for (let i = 0; i < len; i++) {
    const a = ll[i];
    const b = lr[i];
    const c = rl[i];
    const d = rr[i];
    const aa = Math.abs(a);
    const ab = Math.abs(b);
    const ac = Math.abs(c);
    const ad = Math.abs(d);
    if (aa > maxPeak) maxPeak = aa;
    if (ab > maxPeak) maxPeak = ab;
    if (ac > maxPeak) maxPeak = ac;
    if (ad > maxPeak) maxPeak = ad;
    sumSqTotal += a * a + b * b + c * c + d * d;
  }

  const sumSq = 0.5 * sumSqTotal;
  const parsevalGain = effTargetGain / Math.sqrt(Math.max(1e-12, sumSq));
  const gain = maxPeak > 1e-12
    ? Math.min(targetPeak / maxPeak, parsevalGain)
    : 1.0;

  let peakLinear = 0;
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    ll[i] *= gain;
    lr[i] *= gain;
    rl[i] *= gain;
    rr[i] *= gain;
    const lp = Math.abs(ll[i]);
    const bp = Math.abs(lr[i]);
    const cp = Math.abs(rl[i]);
    const dp = Math.abs(rr[i]);
    if (lp > peakLinear) peakLinear = lp;
    if (bp > peakLinear) peakLinear = bp;
    if (cp > peakLinear) peakLinear = cp;
    if (dp > peakLinear) peakLinear = dp;
    left[i] = ll[i] + 0.5 * rl[i];
    right[i] = rr[i] + 0.5 * lr[i];
  }

  const rt60Sec = estimateIrRt60Sec([ll, lr, rl, rr], dstRate);
  const peakDb = peakLinear > 1e-12 ? 20 * Math.log10(peakLinear) : -120;
  const normGainDb = gain > 1e-12 ? 20 * Math.log10(gain) : -120;
  const parsevalL2Norm = Math.sqrt(sumSq) * gain;

  return {
    ll,
    lr,
    rl,
    rr,
    left,
    right,
    sampleRate: dstRate,
    numChannels: rawChCount >= 4 ? 4 : rawChCount,
    isTrueStereo4Ch,
    durationSec: len / dstRate,
    rt60Sec,
    peakLinear,
    peakDb,
    normGainDb,
    parsevalL2Norm,
  };
}

/**
 * Convenience pipeline: parse a WAV ArrayBuffer and normalize to True-Stereo matrix.
 */
export function loadCustomIrFromArrayBuffer(
  arrayBuffer,
  {
    targetSampleRate = 48000,
    name = 'Custom IR',
    maxDurationSec = 8.0,
    targetPeak = 0.85,
    targetGain = undefined,
    targetRmsEnergy = undefined,
    synthesizeCrossTerms = false,
  } = {},
) {
  const parsed = parseWavArrayBuffer(arrayBuffer);
  const normalized = normalizeTrueStereoImpulse(parsed, {
    targetSampleRate,
    maxDurationSec,
    targetPeak,
    targetGain,
    targetRmsEnergy,
    synthesizeCrossTerms,
  });
  return {
    ...normalized,
    name: String(name || 'Custom IR'),
    sourceSampleRate: parsed.sampleRate,
    sourceBitsPerSample: parsed.bitsPerSample,
  };
}
