// Sonora — Zero-Dependency Lossless Audio Metadata Parser, Pure JS WAV Decoder & Reference Track Player
// Supports FLAC (STREAMINFO + VORBIS_COMMENT), ID3v2.3/v2.4, Ogg Vorbis/Opus, RIFF WAV (fmt + LIST/INFO + id3),
// ID3v1, and smart filename fallback. Pure helpers are Node-testable with zero DOM dependencies.
// Named ES exports ONLY (compatible with app/build-preview.mjs).

export const SUPPORTED_AUDIO_EXTENSIONS = Object.freeze(['.flac', '.wav', '.mp3', '.ogg', '.m4a', '.aac']);

const SUPPORTED_MIME_TYPES = Object.freeze([
  'audio/flac',
  'audio/x-flac',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/x-aac',
]);

const WAVE_FORMAT_PCM = 1;
const WAVE_FORMAT_IEEE_FLOAT = 3;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;
const DEFAULT_PEAK_BUCKETS = 120;

const _utf8Decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;
const _utf16LeDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-16le', { fatal: false }) : null;
const _utf16BeDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-16be', { fatal: false }) : null;

function toUint8View(input) {
  if (!input) return null;
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

function getExtension(name) {
  const s = String(name || '').trim().toLowerCase();
  const q = s.indexOf('?');
  const clean = q >= 0 ? s.slice(0, q) : s;
  const slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  const base = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot) : '';
}

export function isSupportedAudioFile(fileOrName) {
  if (!fileOrName) return false;
  const name = typeof fileOrName === 'string' ? fileOrName : String(fileOrName.name || '');
  const ext = getExtension(name);
  if (ext && SUPPORTED_AUDIO_EXTENSIONS.includes(ext)) return true;
  if (typeof fileOrName === 'object' && fileOrName.type) {
    const mime = String(fileOrName.type).split(';')[0].trim().toLowerCase();
    if (SUPPORTED_MIME_TYPES.includes(mime)) return true;
  }
  return false;
}

function cleanTagString(str) {
  if (!str) return '';
  return String(str).replace(/\u0000+/g, ' ').replace(/\s+/g, ' ').trim();
}

function decodeAscii(bytes, start, end) {
  let out = '';
  const hi = Math.min(bytes.length, end);
  for (let i = Math.max(0, start); i < hi; i++) {
    const c = bytes[i];
    if (c === 0) continue;
    out += String.fromCharCode(c);
  }
  return out;
}

function decodeLatin1(bytes, start, end) {
  let out = '';
  const hi = Math.min(bytes.length, end);
  for (let i = Math.max(0, start); i < hi; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return cleanTagString(out);
}

function decodeUtf8(bytes, start, end) {
  const s = Math.max(0, start);
  const e = Math.min(bytes.length, end);
  if (e <= s) return '';
  const slice = bytes.subarray(s, e);
  if (_utf8Decoder) {
    return cleanTagString(_utf8Decoder.decode(slice));
  }
  // Minimal UTF-8 fallback when TextDecoder is absent
  let out = '';
  let i = 0;
  while (i < slice.length) {
    const b0 = slice[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < slice.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (slice[i++] & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < slice.length) {
      const b1 = slice[i++];
      const b2 = slice[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < slice.length) {
      const b1 = slice[i++];
      const b2 = slice[i++];
      const b3 = slice[i++];
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const off = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (off >> 10), 0xdc00 + (off & 0x3ff));
    } else {
      out += '\uFFFD';
    }
  }
  return cleanTagString(out);
}

function decodeUtf16(bytes, start, end, bigEndian) {
  const s = Math.max(0, start);
  const e = Math.min(bytes.length, end);
  if (e - s < 2) return '';
  const evenEnd = s + ((e - s) & ~1);
  const slice = bytes.subarray(s, evenEnd);
  if (!bigEndian && _utf16LeDecoder) {
    return cleanTagString(_utf16LeDecoder.decode(slice));
  }
  if (bigEndian && _utf16BeDecoder) {
    return cleanTagString(_utf16BeDecoder.decode(slice));
  }
  let out = '';
  for (let i = 0; i < slice.length; i += 2) {
    const code = bigEndian ? ((slice[i] << 8) | slice[i + 1]) : (slice[i] | (slice[i + 1] << 8));
    if (code !== 0) out += String.fromCharCode(code);
  }
  return cleanTagString(out);
}

function decodeId3TextFrame(bytes, start, end) {
  if (end <= start) return '';
  const enc = bytes[start];
  const ps = start + 1;
  if (ps >= end) return '';
  if (enc === 0) return decodeLatin1(bytes, ps, end);
  if (enc === 1) {
    if (end - ps >= 2) {
      if (bytes[ps] === 0xff && bytes[ps + 1] === 0xfe) {
        return decodeUtf16(bytes, ps + 2, end, false);
      }
      if (bytes[ps] === 0xfe && bytes[ps + 1] === 0xff) {
        return decodeUtf16(bytes, ps + 2, end, true);
      }
    }
    return decodeUtf16(bytes, ps, end, false);
  }
  if (enc === 2) return decodeUtf16(bytes, ps, end, true);
  if (enc === 3) return decodeUtf8(bytes, ps, end);
  return decodeLatin1(bytes, ps, end);
}

function readUint32LE(bytes, off) {
  return (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0;
}

function readUint32BE(bytes, off) {
  return ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
}

function readUint16LE(bytes, off) {
  return bytes[off] | (bytes[off + 1] << 8);
}

function readSynchsafe32(bytes, off) {
  return (
    ((bytes[off] & 0x7f) << 21) |
    ((bytes[off + 1] & 0x7f) << 14) |
    ((bytes[off + 2] & 0x7f) << 7) |
    (bytes[off + 3] & 0x7f)
  ) >>> 0;
}

function matchAscii(bytes, off, str) {
  if (off < 0 || off + str.length > bytes.length) return false;
  for (let i = 0; i < str.length; i++) {
    if (bytes[off + i] !== str.charCodeAt(i)) return false;
  }
  return true;
}

function applyVorbisCommentBlock(bytes, start, end, meta) {
  if (start + 8 > end) return;
  const vendorLen = readUint32LE(bytes, start);
  let pos = start + 4 + vendorLen;
  if (pos + 4 > end) return;
  const count = Math.min(4096, readUint32LE(bytes, pos));
  pos += 4;
  for (let i = 0; i < count; i++) {
    if (pos + 4 > end) break;
    const entryLen = readUint32LE(bytes, pos);
    pos += 4;
    if (entryLen === 0 || pos + entryLen > end) {
      if (pos + entryLen > end) break;
      continue;
    }
    const text = decodeUtf8(bytes, pos, pos + entryLen);
    pos += entryLen;
    const eq = text.indexOf('=');
    if (eq <= 0) continue;
    const key = text.slice(0, eq).trim().toUpperCase();
    const val = text.slice(eq + 1).trim();
    if (!val) continue;
    if (key === 'TITLE' && !meta.title) meta.title = val;
    else if (key === 'ARTIST' && !meta.artist) meta.artist = val;
    else if (key === 'ALBUM' && !meta.album) meta.album = val;
  }
}

function parseFlacBlocks(bytes, offset, meta) {
  meta.format = 'FLAC';
  let pos = offset + 4;
  const len = bytes.length;
  for (let guard = 0; guard < 128 && pos + 4 <= len; guard++) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    const blockStart = pos + 4;
    const blockEnd = Math.min(len, blockStart + blockLen);

    if (blockType === 0 && blockEnd - blockStart >= 18) {
      // STREAMINFO: bytes 10..17 hold 20b sampleRate, 3b channels-1, 5b bps-1, 36b totalSamples
      const b10 = bytes[blockStart + 10];
      const b11 = bytes[blockStart + 11];
      const b12 = bytes[blockStart + 12];
      const b13 = bytes[blockStart + 13];
      const sr = (b10 << 12) | (b11 << 4) | ((b12 >> 4) & 0x0f);
      const ch = ((b12 >> 1) & 0x07) + 1;
      const bps = (((b12 & 0x01) << 4) | ((b13 >> 4) & 0x0f)) + 1;
      if (sr > 0) meta.sampleRate = sr;
      if (ch > 0) meta.channels = ch;
      if (bps > 0) meta.bitDepth = bps;
    } else if (blockType === 4) {
      applyVorbisCommentBlock(bytes, blockStart, blockEnd, meta);
    }

    pos = blockStart + blockLen;
    if (isLast || blockLen === 0 || pos >= len) break;
  }
}

function parseId3v2Tag(bytes, offset, meta) {
  if (offset + 10 > bytes.length || !matchAscii(bytes, offset, 'ID3')) return offset;
  const verMajor = bytes[offset + 3];
  const flags = bytes[offset + 5];
  const tagSize = readSynchsafe32(bytes, offset + 6);
  const tagEnd = Math.min(bytes.length, offset + 10 + tagSize);
  if (verMajor !== 3 && verMajor !== 4) return tagEnd;

  let pos = offset + 10;
  if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    if (verMajor === 4) {
      const extSize = readSynchsafe32(bytes, pos);
      pos += Math.max(4, extSize);
    } else {
      const extSize = readUint32BE(bytes, pos);
      pos += 4 + extSize;
    }
  }

  for (let guard = 0; guard < 512 && pos + 10 <= tagEnd; guard++) {
    if (bytes[pos] === 0 && bytes[pos + 1] === 0 && bytes[pos + 2] === 0 && bytes[pos + 3] === 0) break;
    const frameId = decodeAscii(bytes, pos, pos + 4);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
    const frameSize = verMajor === 4 ? readSynchsafe32(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
    const frameStart = pos + 10;
    const frameEnd = Math.min(tagEnd, frameStart + frameSize);
    if (frameSize === 0 || frameStart > tagEnd) break;

    if (frameId === 'TIT2' && !meta.title) {
      meta.title = decodeId3TextFrame(bytes, frameStart, frameEnd);
    } else if (frameId === 'TPE1' && !meta.artist) {
      meta.artist = decodeId3TextFrame(bytes, frameStart, frameEnd);
    } else if (frameId === 'TALB' && !meta.album) {
      meta.album = decodeId3TextFrame(bytes, frameStart, frameEnd);
    }
    pos = frameStart + frameSize;
  }
  return tagEnd;
}

function parseOggStream(bytes, offset, meta) {
  meta.format = 'OGG';
  let pos = offset;
  const len = bytes.length;
  let packetChunks = [];
  let packetsParsed = 0;

  const flushPacket = (chunks) => {
    let total = 0;
    for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
    if (total === 0) return;
    let pkt;
    if (chunks.length === 1) {
      pkt = chunks[0];
    } else {
      pkt = new Uint8Array(total);
      let w = 0;
      for (let i = 0; i < chunks.length; i++) {
        pkt.set(chunks[i], w);
        w += chunks[i].length;
      }
    }
    packetsParsed++;

    if (pkt.length >= 16 && pkt[0] === 0x01 && matchAscii(pkt, 1, 'vorbis')) {
      meta.format = 'OGG';
      meta.channels = pkt[11] || meta.channels;
      meta.sampleRate = readUint32LE(pkt, 12) || meta.sampleRate;
    } else if (pkt.length >= 19 && matchAscii(pkt, 0, 'OpusHead')) {
      meta.format = 'OPUS';
      meta.channels = pkt[9] || meta.channels;
      const sr = readUint32LE(pkt, 12);
      if (sr > 0) meta.sampleRate = sr;
    } else if (pkt.length >= 7 && pkt[0] === 0x03 && matchAscii(pkt, 1, 'vorbis')) {
      applyVorbisCommentBlock(pkt, 7, pkt.length, meta);
    } else if (pkt.length >= 8 && matchAscii(pkt, 0, 'OpusTags')) {
      applyVorbisCommentBlock(pkt, 8, pkt.length, meta);
    }
  };

  for (let page = 0; page < 16 && pos + 27 <= len && packetsParsed < 6; page++) {
    if (!matchAscii(bytes, pos, 'OggS')) break;
    const headerType = bytes[pos + 5];
    const segCount = bytes[pos + 26];
    const segTableEnd = pos + 27 + segCount;
    if (segTableEnd > len) break;

    if ((headerType & 0x01) === 0 && packetChunks.length > 0) {
      packetChunks = [];
    }

    let dataPos = segTableEnd;
    for (let s = 0; s < segCount; s++) {
      const segLen = bytes[pos + 27 + s];
      if (dataPos + segLen > len) {
        dataPos = len;
        break;
      }
      if (segLen > 0) {
        packetChunks.push(bytes.subarray(dataPos, dataPos + segLen));
      }
      dataPos += segLen;
      if (segLen < 255) {
        flushPacket(packetChunks);
        packetChunks = [];
        if (packetsParsed >= 6) break;
      }
    }
    pos = dataPos;
  }
}

function parseRiffWavMetadata(bytes, offset, meta) {
  meta.format = 'WAV';
  let pos = offset + 12;
  const len = bytes.length;
  for (let guard = 0; guard < 128 && pos + 8 <= len; guard++) {
    const chunkId = decodeAscii(bytes, pos, pos + 4);
    const chunkSize = readUint32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    const dataEnd = Math.min(len, dataStart + chunkSize);

    if (chunkId === 'fmt ' && dataEnd - dataStart >= 16) {
      const ch = readUint16LE(bytes, dataStart + 2);
      const sr = readUint32LE(bytes, dataStart + 4);
      const bps = readUint16LE(bytes, dataStart + 14);
      if (ch > 0) meta.channels = ch;
      if (sr > 0) meta.sampleRate = sr;
      if (bps > 0) meta.bitDepth = bps;
    } else if (chunkId === 'LIST' && dataEnd - dataStart >= 4 && matchAscii(bytes, dataStart, 'INFO')) {
      let sp = dataStart + 4;
      for (let sub = 0; sub < 64 && sp + 8 <= dataEnd; sub++) {
        const subId = decodeAscii(bytes, sp, sp + 4);
        const subSize = readUint32LE(bytes, sp + 4);
        const ss = sp + 8;
        const se = Math.min(dataEnd, ss + subSize);
        if (subId === 'INAM' && !meta.title) meta.title = decodeUtf8(bytes, ss, se);
        else if (subId === 'IART' && !meta.artist) meta.artist = decodeUtf8(bytes, ss, se);
        else if (subId === 'IPRD' && !meta.album) meta.album = decodeUtf8(bytes, ss, se);
        sp = ss + subSize + (subSize & 1);
      }
    } else if ((chunkId === 'id3 ' || chunkId === 'ID3 ') && dataEnd - dataStart >= 10) {
      parseId3v2Tag(bytes, dataStart, meta);
    }

    const padded = chunkSize + (chunkSize & 1);
    const nextPos = dataStart + padded;
    if (nextPos <= pos || nextPos >= len) break;
    pos = nextPos;
  }
}

function parseId3v1Tag(bytes, meta) {
  if (bytes.length < 128) return;
  const start = bytes.length - 128;
  if (!matchAscii(bytes, start, 'TAG')) return;
  if (!meta.title) meta.title = decodeLatin1(bytes, start + 3, start + 33);
  if (!meta.artist) meta.artist = decodeLatin1(bytes, start + 33, start + 63);
  if (!meta.album) meta.album = decodeLatin1(bytes, start + 63, start + 93);
}

function parseFilenameFallback(fileName) {
  const raw = String(fileName || '').trim();
  if (!raw) return { artist: '', title: '', format: '' };
  const slash = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'));
  const base = slash >= 0 ? raw.slice(slash + 1) : raw;
  const dot = base.lastIndexOf('.');
  const ext = dot >= 0 ? base.slice(dot + 1).toUpperCase() : '';
  let stem = dot >= 0 ? base.slice(0, dot) : base;
  // Strip leading track numbers like "01 - ", "01. ", "01_", "02) "
  stem = stem.replace(/^\d{1,3}\s*(?:[-._)]|\s-\s)\s*/, '').trim();
  if (stem && !stem.includes(' ') && stem.includes('_')) {
    stem = stem.replace(/_+/g, ' ').trim();
  }
  const dashMatch = stem.split(/\s+[-–—]\s+/);
  if (dashMatch.length >= 2) {
    return {
      artist: dashMatch[0].trim(),
      title: dashMatch.slice(1).join(' - ').trim(),
      format: ext,
    };
  }
  return { artist: '', title: stem.trim(), format: ext };
}

function isMp3SyncFrame(bytes, off) {
  if (off + 2 > bytes.length) return false;
  return bytes[off] === 0xff && (bytes[off + 1] & 0xe0) === 0xe0 && (bytes[off + 1] & 0x06) !== 0;
}

function isAdtsAacFrame(bytes, off) {
  if (off + 2 > bytes.length) return false;
  return bytes[off] === 0xff && (bytes[off + 1] & 0xf6) === 0xf0;
}

export function parseAudioFileMetadata(bufferOrUint8, fileName = '') {
  const bytes = toUint8View(bufferOrUint8);
  const meta = {
    title: '',
    artist: '',
    album: '',
    displayTitle: '',
    format: '',
    sampleRate: 0,
    bitDepth: 0,
    channels: 0,
  };

  if (bytes && bytes.length >= 4) {
    let scanOffset = 0;
    if (matchAscii(bytes, 0, 'ID3') && bytes.length >= 10) {
      scanOffset = parseId3v2Tag(bytes, 0, meta);
      meta.format = 'MP3';
    }

    if (matchAscii(bytes, scanOffset, 'fLaC')) {
      parseFlacBlocks(bytes, scanOffset, meta);
    } else if (matchAscii(bytes, scanOffset, 'OggS')) {
      parseOggStream(bytes, scanOffset, meta);
    } else if (bytes.length >= scanOffset + 12 && matchAscii(bytes, scanOffset, 'RIFF') && matchAscii(bytes, scanOffset + 8, 'WAVE')) {
      parseRiffWavMetadata(bytes, scanOffset, meta);
    } else if (bytes.length >= 8 && matchAscii(bytes, 4, 'ftyp')) {
      meta.format = 'M4A';
    } else if (!meta.format) {
      if (isAdtsAacFrame(bytes, scanOffset)) meta.format = 'AAC';
      else if (isMp3SyncFrame(bytes, scanOffset)) meta.format = 'MP3';
    }

    // Trailing ID3v1 fallback (only when tags remain incomplete)
    if (!meta.title || !meta.artist || !meta.album) {
      parseId3v1Tag(bytes, meta);
    }
  }

  const fallback = parseFilenameFallback(fileName);
  if (!meta.format) {
    meta.format = fallback.format || 'AUDIO';
  }
  if (!meta.title) {
    if (!meta.artist && fallback.artist) meta.artist = fallback.artist;
    meta.title = fallback.title || 'Untitled Track';
  }
  if (meta.artist && meta.title) {
    meta.displayTitle = `${meta.artist} — ${meta.title}`;
  } else {
    meta.displayTitle = meta.title || meta.artist || 'Untitled Track';
  }

  return meta;
}

export function decodeWavBuffer(arrayBuffer) {
  const bytes = toUint8View(arrayBuffer);
  if (!bytes || bytes.length < 44) {
    throw new Error('Invalid WAV buffer: too short.');
  }
  if (!matchAscii(bytes, 0, 'RIFF') || !matchAscii(bytes, 8, 'WAVE')) {
    throw new Error('Invalid WAV header: missing RIFF/WAVE signature.');
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let fmtFound = false;
  let formatTag = 0;
  let numberOfChannels = 0;
  let sampleRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataSize = 0;

  while (pos + 8 <= bytes.length) {
    const id = decodeAscii(bytes, pos, pos + 4);
    const size = dv.getUint32(pos + 4, true);
    const payloadStart = pos + 8;
    const payloadEnd = Math.min(bytes.length, payloadStart + size);

    if (id === 'fmt ' && payloadEnd - payloadStart >= 16) {
      fmtFound = true;
      formatTag = dv.getUint16(payloadStart, true);
      numberOfChannels = dv.getUint16(payloadStart + 2, true);
      sampleRate = dv.getUint32(payloadStart + 4, true);
      blockAlign = dv.getUint16(payloadStart + 12, true);
      bitsPerSample = dv.getUint16(payloadStart + 14, true);
      if (formatTag === WAVE_FORMAT_EXTENSIBLE && payloadEnd - payloadStart >= 26) {
        // SubFormat GUID starts at offset 24 inside fmt payload (first 2 bytes hold actual format tag)
        formatTag = dv.getUint16(payloadStart + 24, true);
      }
    } else if (id === 'data') {
      dataStart = payloadStart;
      dataSize = Math.max(0, payloadEnd - payloadStart);
      if (fmtFound) break;
    }

    const padded = size + (size & 1);
    const nextPos = payloadStart + padded;
    if (nextPos <= pos) break;
    pos = nextPos;
  }

  if (!fmtFound || dataStart < 0) {
    throw new Error('Invalid WAV buffer: missing fmt or data chunk.');
  }
  if (numberOfChannels < 1 || numberOfChannels > 32) {
    throw new Error(`Unsupported WAV channel count: ${numberOfChannels}`);
  }
  if (sampleRate < 1000) {
    throw new Error(`Unsupported WAV sample rate: ${sampleRate}`);
  }
  if (formatTag !== WAVE_FORMAT_PCM && formatTag !== WAVE_FORMAT_IEEE_FLOAT) {
    throw new Error(`Unsupported WAV format tag: ${formatTag}`);
  }

  const bytesPerSample = bitsPerSample >> 3;
  const frameBytes = blockAlign > 0 ? blockAlign : (bytesPerSample * numberOfChannels);
  if (bytesPerSample <= 0 || frameBytes <= 0) {
    throw new Error(`Unsupported WAV bit depth: ${bitsPerSample}`);
  }

  const length = Math.floor(dataSize / frameBytes);
  const channels = new Array(numberOfChannels);
  for (let c = 0; c < numberOfChannels; c++) {
    channels[c] = new Float32Array(length);
  }

  if (formatTag === WAVE_FORMAT_PCM) {
    if (bitsPerSample === 8) {
      for (let i = 0; i < length; i++) {
        const base = dataStart + i * frameBytes;
        for (let c = 0; c < numberOfChannels; c++) {
          channels[c][i] = (bytes[base + c] - 128) / 128;
        }
      }
    } else if (bitsPerSample === 16) {
      for (let i = 0; i < length; i++) {
        const base = dataStart + i * frameBytes;
        for (let c = 0; c < numberOfChannels; c++) {
          channels[c][i] = dv.getInt16(base + c * 2, true) / 32768;
        }
      }
    } else if (bitsPerSample === 24) {
      for (let i = 0; i < length; i++) {
        const base = dataStart + i * frameBytes;
        for (let c = 0; c < numberOfChannels; c++) {
          const off = base + c * 3;
          let sample = bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16);
          if (sample & 0x800000) sample |= 0xff000000;
          channels[c][i] = sample / 8388608;
        }
      }
    } else if (bitsPerSample === 32) {
      for (let i = 0; i < length; i++) {
        const base = dataStart + i * frameBytes;
        for (let c = 0; c < numberOfChannels; c++) {
          channels[c][i] = dv.getInt32(base + c * 4, true) / 2147483648;
        }
      }
    } else {
      throw new Error(`Unsupported WAV PCM bit depth: ${bitsPerSample}`);
    }
  } else if (formatTag === WAVE_FORMAT_IEEE_FLOAT) {
    if (bitsPerSample === 32) {
      for (let i = 0; i < length; i++) {
        const base = dataStart + i * frameBytes;
        for (let c = 0; c < numberOfChannels; c++) {
          const v = dv.getFloat32(base + c * 4, true);
          channels[c][i] = Number.isFinite(v) ? v : 0;
        }
      }
    } else {
      throw new Error(`Unsupported WAV IEEE float bit depth: ${bitsPerSample}`);
    }
  }

  return {
    sampleRate,
    numberOfChannels,
    length,
    duration: length / sampleRate,
    channels,
  };
}

export function computeWaveformPeaks(channelArrays, bucketCount = DEFAULT_PEAK_BUCKETS) {
  const buckets = Math.max(1, Math.floor(Number(bucketCount) || DEFAULT_PEAK_BUCKETS));
  const out = new Float32Array(buckets);
  if (!channelArrays) return out;

  const list = Array.isArray(channelArrays)
    ? channelArrays.filter((c) => c && c.length > 0)
    : (channelArrays.length > 0 ? [channelArrays] : []);
  if (!list.length) return out;

  let maxLen = 0;
  for (let c = 0; c < list.length; c++) {
    if (list[c].length > maxLen) maxLen = list[c].length;
  }
  if (maxLen === 0) return out;

  let globalMax = 0;
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor((b * maxLen) / buckets);
    const end = Math.max(start + 1, Math.floor(((b + 1) * maxLen) / buckets));
    let peak = 0;
    for (let c = 0; c < list.length; c++) {
      const ch = list[c];
      const hi = Math.min(end, ch.length);
      for (let i = start; i < hi; i++) {
        const v = ch[i];
        if (!Number.isFinite(v)) continue;
        const av = v < 0 ? -v : v;
        if (av > peak) peak = av;
      }
    }
    out[b] = peak;
    if (peak > globalMax) globalMax = peak;
  }

  if (globalMax > 0) {
    const inv = 1 / globalMax;
    for (let b = 0; b < buckets; b++) {
      const n = out[b] * inv;
      out[b] = n > 1 ? 1 : (n < 0 ? 0 : n);
    }
  }
  return out;
}

function createEmptyMetadata() {
  return {
    title: '',
    artist: '',
    album: '',
    displayTitle: '',
    format: '',
    sampleRate: 0,
    bitDepth: 0,
    channels: 0,
  };
}

function buildAudioBufferFromDecoded(audioCtx, decoded) {
  if (audioCtx && typeof audioCtx.createBuffer === 'function') {
    const buf = audioCtx.createBuffer(decoded.numberOfChannels, Math.max(1, decoded.length), decoded.sampleRate);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      if (typeof buf.copyToChannel === 'function') {
        buf.copyToChannel(decoded.channels[c], c);
      } else if (typeof buf.getChannelData === 'function') {
        buf.getChannelData(c).set(decoded.channels[c]);
      }
    }
    return buf;
  }
  return {
    sampleRate: decoded.sampleRate,
    numberOfChannels: decoded.numberOfChannels,
    length: decoded.length,
    duration: decoded.duration,
    getChannelData(c) {
      return decoded.channels[c] || new Float32Array(0);
    },
  };
}

const REPEAT_MODES = Object.freeze(['off', 'all', 'one']);

function normalizeRepeatMode(mode) {
  const key = String(mode ?? '').trim().toLowerCase();
  return REPEAT_MODES.includes(key) ? key : 'off';
}

export class ReferenceTrackPlayer {
  constructor({ audioCtx = null, destinationNode = null, onStateChange = null } = {}) {
    this.audioCtx = audioCtx || null;
    this.destinationNode = destinationNode || null;
    this.onStateChange = typeof onStateChange === 'function' ? onStateChange : null;

    this.loaded = false;
    this.playing = false;
    this.loop = false;
    this.playbackRate = 1.0;

    // Multi-track gapless playlist queue
    this.queue = [];
    this.queueIndex = -1;
    this.shuffle = false;
    this.repeatMode = 'off'; // 'off' | 'all' | 'one'
    this._shuffleOrder = [];
    this._nextTrackSeq = 1;

    // Sample-accurate A-B loop audition markers
    this.loopA = null;
    this.loopB = null;
    this.abLoopActive = false;

    this.buffer = null;
    this.sourceNode = null;
    this.duration = 0;
    this._offsetSec = 0;
    this._startCtxTime = 0;

    this._useElement = false;
    this._audioEl = null;
    this._audioElNode = null;
    this._objectUrl = '';

    this.metadata = createEmptyMetadata();
    this.waveformPeaks = new Float32Array(DEFAULT_PEAK_BUCKETS);

    this._loadToken = 0;
    this._disposed = false;
  }

  setDestination(audioCtx, destinationNode) {
    if (audioCtx) this.audioCtx = audioCtx;
    if (destinationNode !== undefined) this.destinationNode = destinationNode;
    if (this._useElement && this._audioElNode && this.destinationNode) {
      try { this._audioElNode.disconnect(); } catch {}
      try { this._audioElNode.connect(this.destinationNode); } catch {}
    }
  }

  _now() {
    if (this.audioCtx && Number.isFinite(this.audioCtx.currentTime)) {
      return this.audioCtx.currentTime;
    }
    return (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
  }

  _emitState() {
    if (this._disposed || !this.onStateChange) return;
    this.onStateChange(this.getState());
  }

  _syncSourceLoop() {
    const src = this.sourceNode;
    if (!src) return;
    if (this.abLoopActive && this.loopA !== null && this.loopB !== null && this.loopB > this.loopA) {
      src.loop = true;
      src.loopStart = this.loopA;
      src.loopEnd = this.loopB;
    } else {
      src.loop = this.loop;
      try {
        if ('loopStart' in src || src.loopStart !== undefined) src.loopStart = 0;
        if ('loopEnd' in src || src.loopEnd !== undefined) src.loopEnd = this.duration > 0 ? this.duration : 0;
      } catch {}
    }
  }

  _teardownSourceNode() {
    const src = this.sourceNode;
    this.sourceNode = null;
    if (!src) return;
    try { src.onended = null; } catch {}
    try { if (typeof src.stop === 'function') src.stop(); } catch {}
    try { if (typeof src.disconnect === 'function') src.disconnect(); } catch {}
  }

  _teardownElement() {
    if (this._audioEl) {
      try { this._audioEl.pause(); } catch {}
      try { this._audioEl.src = ''; } catch {}
      try { this._audioEl.removeAttribute?.('src'); } catch {}
    }
    if (this._audioElNode) {
      try { this._audioElNode.disconnect(); } catch {}
    }
    if (this._objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(this._objectUrl); } catch {}
    }
    this._objectUrl = '';
    this._useElement = false;
  }

  _rebuildShuffleOrder(anchorIndex = this.queueIndex) {
    const len = this.queue.length;
    if (len === 0) {
      this._shuffleOrder = [];
      return;
    }
    const order = new Array(len);
    for (let i = 0; i < len; i++) order[i] = i;
    // Fisher-Yates shuffle
    for (let i = len - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    if (anchorIndex >= 0 && anchorIndex < len) {
      const pos = order.indexOf(anchorIndex);
      if (pos > 0) {
        const tmp = order[0];
        order[0] = order[pos];
        order[pos] = tmp;
      }
    }
    this._shuffleOrder = order;
  }

  _getAdjacentQueueIndex(dir, { wrap = false } = {}) {
    const len = this.queue.length;
    if (len === 0) return -1;
    if (this.shuffle && this._shuffleOrder.length === len && this.queueIndex >= 0) {
      const pos = this._shuffleOrder.indexOf(this.queueIndex);
      if (pos >= 0) {
        const nextPos = pos + dir;
        if (nextPos >= 0 && nextPos < len) return this._shuffleOrder[nextPos];
        if (wrap) return this._shuffleOrder[((nextPos % len) + len) % len];
        return -1;
      }
    }
    const cur = this.queueIndex >= 0 ? this.queueIndex : (dir >= 0 ? -1 : 0);
    const nextIdx = cur + dir;
    if (nextIdx >= 0 && nextIdx < len) return nextIdx;
    if (wrap) return ((nextIdx % len) + len) % len;
    return -1;
  }

  async _decodeQueueItem(item) {
    if (!item) return null;
    if (item.buffer) return item;
    if (item.decodePromise) return item.decodePromise;

    item.decodePromise = (async () => {
      let rawBuf = null;
      if (item.arrayBuffer) {
        const view = toUint8View(item.arrayBuffer);
        if (view && view.byteLength > 0) {
          rawBuf = item.arrayBuffer instanceof ArrayBuffer
            ? item.arrayBuffer
            : view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
        }
      } else if (item.file && typeof item.file.arrayBuffer === 'function') {
        rawBuf = await item.file.arrayBuffer();
        item.arrayBuffer = rawBuf;
      }
      if (!rawBuf || rawBuf.byteLength === 0) {
        item.decodePromise = null;
        return item;
      }

      const bytes = toUint8View(rawBuf);
      const parsedMeta = parseAudioFileMetadata(bytes, item.fileName);
      item.metadata = {
        ...parsedMeta,
        title: parsedMeta.title || item.metadata.title,
        artist: parsedMeta.artist || item.metadata.artist,
        album: parsedMeta.album || item.metadata.album,
        displayTitle: parsedMeta.displayTitle || item.metadata.displayTitle,
        format: parsedMeta.format || item.metadata.format,
        sampleRate: parsedMeta.sampleRate || item.metadata.sampleRate,
        bitDepth: parsedMeta.bitDepth || item.metadata.bitDepth,
        channels: parsedMeta.channels || item.metadata.channels,
      };

      let audioBuffer = null;
      let channelArrays = null;
      if (this.audioCtx && typeof this.audioCtx.decodeAudioData === 'function') {
        try {
          audioBuffer = await this.audioCtx.decodeAudioData(rawBuf.slice(0));
        } catch {
          audioBuffer = null;
        }
      }
      if (!audioBuffer) {
        try {
          const decoded = decodeWavBuffer(rawBuf);
          audioBuffer = buildAudioBufferFromDecoded(this.audioCtx, decoded);
          channelArrays = decoded.channels;
        } catch {
          audioBuffer = null;
        }
      }
      if (audioBuffer && !channelArrays) {
        const chCount = Math.max(0, audioBuffer.numberOfChannels || 0);
        channelArrays = [];
        for (let c = 0; c < chCount; c++) {
          if (typeof audioBuffer.getChannelData === 'function') {
            channelArrays.push(audioBuffer.getChannelData(c));
          }
        }
      }
      if (audioBuffer) {
        if (!item.metadata.sampleRate && audioBuffer.sampleRate) item.metadata.sampleRate = audioBuffer.sampleRate;
        if (!item.metadata.channels && audioBuffer.numberOfChannels) item.metadata.channels = audioBuffer.numberOfChannels;
        item.buffer = audioBuffer;
        item.channelArrays = channelArrays;
        item.duration = Number.isFinite(audioBuffer.duration)
          ? audioBuffer.duration
          : (audioBuffer.sampleRate > 0 ? audioBuffer.length / audioBuffer.sampleRate : 0);
        item.waveformPeaks = computeWaveformPeaks(channelArrays, DEFAULT_PEAK_BUCKETS);
        item.decoded = true;
      }
      item.decodePromise = null;
      return item;
    })();

    return item.decodePromise;
  }

  _predecodeNext() {
    if (this._disposed || this.queue.length < 2) return;
    const nextIdx = this._getAdjacentQueueIndex(1, { wrap: this.repeatMode === 'all' });
    if (nextIdx >= 0 && nextIdx !== this.queueIndex) {
      const nextItem = this.queue[nextIdx];
      if (nextItem && !nextItem.buffer && !nextItem.decodePromise) {
        this._decodeQueueItem(nextItem).catch(() => {});
      }
    }
  }

  async enqueueFiles(filesOrItems, { autoPlay = false, replace = false } = {}) {
    if (this._disposed) throw new Error('ReferenceTrackPlayer has been disposed.');
    const list = Array.from(filesOrItems || []).filter(Boolean);
    if (replace) {
      this._loadToken++;
      this.stop();
      this._teardownElement();
      this.clearABLoop();
      this.queue = [];
      this.queueIndex = -1;
      this._shuffleOrder = [];
      this.buffer = null;
      this.loaded = false;
      this.duration = 0;
      this.metadata = createEmptyMetadata();
      this.waveformPeaks.fill(0);
    }

    const firstAddedIdx = this.queue.length;
    const added = [];
    for (const entry of list) {
      let file = null;
      let arrayBuffer = null;
      let fileName = '';
      let mimeType = '';
      let metaBytes = null;

      if (typeof entry.arrayBuffer === 'function') {
        file = entry;
        fileName = entry.name || '';
        mimeType = entry.type || '';
        if (typeof entry.slice === 'function') {
          try {
            const headLen = Math.min(Number(entry.size) || 262144, 262144);
            metaBytes = toUint8View(await entry.slice(0, headLen).arrayBuffer());
          } catch {
            metaBytes = null;
          }
        }
        if (!metaBytes) {
          try {
            arrayBuffer = await entry.arrayBuffer();
            metaBytes = toUint8View(arrayBuffer);
          } catch {
            metaBytes = null;
          }
        }
      } else if (entry && (entry.arrayBuffer || entry.file)) {
        file = entry.file || null;
        arrayBuffer = entry.arrayBuffer || null;
        fileName = entry.fileName || entry.name || file?.name || '';
        mimeType = entry.mimeType || entry.type || file?.type || '';
        if (arrayBuffer) {
          metaBytes = toUint8View(arrayBuffer);
        } else if (file && typeof file.slice === 'function') {
          try {
            const headLen = Math.min(Number(file.size) || 262144, 262144);
            metaBytes = toUint8View(await file.slice(0, headLen).arrayBuffer());
          } catch {
            metaBytes = null;
          }
        }
      } else {
        continue;
      }

      const metadata = parseAudioFileMetadata(metaBytes, fileName);
      const item = {
        id: `ref-${this._nextTrackSeq++}`,
        fileName,
        mimeType,
        file,
        arrayBuffer,
        metadata,
        buffer: null,
        channelArrays: null,
        duration: 0,
        waveformPeaks: new Float32Array(DEFAULT_PEAK_BUCKETS),
        decoded: false,
        decodePromise: null,
      };
      this.queue.push(item);
      added.push(item);
    }

    if (added.length > 0) {
      this._rebuildShuffleOrder(this.queueIndex >= 0 ? this.queueIndex : firstAddedIdx);
      if (replace || !this.loaded) {
        await this.jumpTo(firstAddedIdx, { autoPlay });
      } else {
        this._predecodeNext();
        this._emitState();
      }
    } else if (replace) {
      this._emitState();
    }
    return this.getQueueSnapshot();
  }

  removeTrack(indexOrId) {
    if (this.queue.length === 0) return this.getQueueSnapshot();
    let idx = -1;
    if (typeof indexOrId === 'number' && Number.isInteger(indexOrId)) {
      if (indexOrId >= 0 && indexOrId < this.queue.length) idx = indexOrId;
    } else {
      idx = this.queue.findIndex((it) => it.id === indexOrId);
    }
    if (idx < 0) return this.getQueueSnapshot();

    const wasActive = idx === this.queueIndex;
    const wasPlaying = this.playing;
    const [removed] = this.queue.splice(idx, 1);
    if (removed) {
      removed.buffer = null;
      removed.channelArrays = null;
      removed.decodePromise = null;
    }

    if (this.queue.length === 0) {
      this.queueIndex = -1;
      this._shuffleOrder = [];
      if (wasActive) {
        this.stop();
        this._teardownElement();
        this.clearABLoop();
        this.buffer = null;
        this.loaded = false;
        this.duration = 0;
        this.metadata = createEmptyMetadata();
        this.waveformPeaks.fill(0);
      }
    } else if (wasActive) {
      const nextIdx = Math.min(idx, this.queue.length - 1);
      this.queueIndex = nextIdx;
      this._rebuildShuffleOrder(nextIdx);
      this.jumpTo(nextIdx, { autoPlay: wasPlaying }).catch(() => {});
    } else {
      if (idx < this.queueIndex) this.queueIndex -= 1;
      this._rebuildShuffleOrder(this.queueIndex);
      this._predecodeNext();
    }
    this._emitState();
    return this.getQueueSnapshot();
  }

  async jumpTo(index, { autoPlay = this.playing } = {}) {
    if (this._disposed || !Number.isInteger(index) || index < 0 || index >= this.queue.length) {
      return this.getState();
    }
    const item = this.queue[index];
    const token = ++this._loadToken;
    this.stop();
    this._teardownElement();
    this.clearABLoop();

    await this._decodeQueueItem(item);
    if (token !== this._loadToken || this._disposed) return this.getState();

    let usedElement = false;
    if (!item.buffer) {
      const canUseElement = typeof Audio !== 'undefined'
        && typeof URL !== 'undefined'
        && typeof URL.createObjectURL === 'function'
        && (item.file || item.arrayBuffer || typeof Blob !== 'undefined')
        && this.audioCtx
        && typeof this.audioCtx.createMediaElementSource === 'function';
      if (!canUseElement) {
        throw new Error(`Unable to decode audio track "${item.fileName || item.metadata.format}".`);
      }
      const blob = item.file || new Blob([item.arrayBuffer], { type: item.mimeType || 'audio/flac' });
      this._attachMediaElement(blob);
      usedElement = true;
    }

    if (token !== this._loadToken || this._disposed) return this.getState();

    this.queueIndex = index;
    this._useElement = usedElement;
    this.buffer = item.buffer;
    this.metadata = item.metadata;
    if (item.buffer) {
      this.duration = item.duration;
      this.waveformPeaks = item.waveformPeaks;
    } else {
      this.duration = Number.isFinite(this._audioEl?.duration) ? this._audioEl.duration : 0;
      this.waveformPeaks.fill(0);
    }
    this.loaded = true;
    this.playing = false;
    this._offsetSec = 0;
    this._startCtxTime = 0;
    this._rebuildShuffleOrder(index);
    this._predecodeNext();
    this._emitState();

    if (autoPlay) {
      this.play();
    }
    return this.getState();
  }

  async next({ autoPlay = true, naturalEnd = false } = {}) {
    if (this._disposed || this.queue.length === 0) return this.getState();
    const wrap = naturalEnd ? (this.repeatMode === 'all') : true;
    const nextIdx = this._getAdjacentQueueIndex(1, { wrap });
    if (nextIdx < 0) {
      this.playing = false;
      this._offsetSec = 0;
      this._emitState();
      return this.getState();
    }
    return this.jumpTo(nextIdx, { autoPlay });
  }

  async prev({ autoPlay = true } = {}) {
    if (this._disposed || this.queue.length === 0) return this.getState();
    const prevIdx = this._getAdjacentQueueIndex(-1, { wrap: true });
    if (prevIdx < 0) return this.getState();
    return this.jumpTo(prevIdx, { autoPlay });
  }

  setShuffle(enabled) {
    this.shuffle = Boolean(enabled);
    this._rebuildShuffleOrder(this.queueIndex);
    this._predecodeNext();
    this._emitState();
    return this.shuffle;
  }

  setRepeatMode(mode) {
    this.repeatMode = normalizeRepeatMode(mode);
    this.loop = this.repeatMode === 'one';
    if (this._useElement && this._audioEl) {
      this._audioEl.loop = this.loop;
    }
    this._syncSourceLoop();
    this._predecodeNext();
    this._emitState();
    return this.repeatMode;
  }

  getQueueSnapshot() {
    return {
      items: this.queue.map((it, idx) => ({
        id: it.id,
        index: idx,
        fileName: it.fileName,
        title: it.metadata.title,
        artist: it.metadata.artist,
        album: it.metadata.album,
        displayTitle: it.metadata.displayTitle,
        format: it.metadata.format,
        sampleRate: it.metadata.sampleRate,
        bitDepth: it.metadata.bitDepth,
        channels: it.metadata.channels,
        duration: it.duration,
        decoded: Boolean(it.buffer),
        active: idx === this.queueIndex,
      })),
      queueIndex: this.queueIndex,
      queueLength: this.queue.length,
      shuffle: this.shuffle,
      repeatMode: this.repeatMode,
    };
  }

  setLoopA(timeSec = this.getCurrentTime()) {
    const raw = Number(timeSec);
    if (!Number.isFinite(raw)) {
      return { loopA: this.loopA, loopB: this.loopB, abLoopActive: this.abLoopActive };
    }
    const clamped = Math.max(0, this.duration > 0 ? Math.min(this.duration, raw) : raw);
    this.loopA = clamped;
    if (this.loopB !== null) {
      if (this.loopB < this.loopA) {
        const tmp = this.loopA;
        this.loopA = this.loopB;
        this.loopB = tmp;
      }
      this.abLoopActive = (this.loopB - this.loopA) >= 0.02;
    } else {
      this.abLoopActive = false;
    }
    this._syncSourceLoop();
    this._emitState();
    return { loopA: this.loopA, loopB: this.loopB, abLoopActive: this.abLoopActive };
  }

  setLoopB(timeSec = this.getCurrentTime()) {
    const raw = Number(timeSec);
    if (!Number.isFinite(raw)) {
      return { loopA: this.loopA, loopB: this.loopB, abLoopActive: this.abLoopActive };
    }
    const clamped = Math.max(0, this.duration > 0 ? Math.min(this.duration, raw) : raw);
    if (this.loopA !== null) {
      if (clamped < this.loopA) {
        this.loopB = this.loopA;
        this.loopA = clamped;
      } else {
        this.loopB = clamped;
      }
      this.abLoopActive = (this.loopB - this.loopA) >= 0.02;
    } else {
      this.loopB = clamped;
      this.abLoopActive = false;
    }
    this._syncSourceLoop();
    this._emitState();
    return { loopA: this.loopA, loopB: this.loopB, abLoopActive: this.abLoopActive };
  }

  clearABLoop() {
    this.loopA = null;
    this.loopB = null;
    this.abLoopActive = false;
    this._syncSourceLoop();
    this._emitState();
    return { loopA: null, loopB: null, abLoopActive: false };
  }

  _attachMediaElement(blob) {
    this._objectUrl = URL.createObjectURL(blob);
    if (!this._audioEl) {
      this._audioEl = new Audio();
      this._audioEl.crossOrigin = 'anonymous';
      this._audioElNode = this.audioCtx.createMediaElementSource(this._audioEl);
      this._audioEl.addEventListener('ended', () => {
        if (!this._useElement || this.abLoopActive || this.loop || this.repeatMode === 'one') return;
        if (this.queue.length > 0 && this.queueIndex >= 0) {
          this.next({ autoPlay: true, naturalEnd: true }).catch(() => {});
          return;
        }
        this.playing = false;
        this._offsetSec = 0;
        this._emitState();
      });
      this._audioEl.addEventListener('loadedmetadata', () => {
        if (!this._useElement) return;
        if (Number.isFinite(this._audioEl.duration) && this._audioEl.duration > 0) {
          this.duration = this._audioEl.duration;
          this._emitState();
        }
      });
    }
    this._audioEl.src = this._objectUrl;
    this._audioEl.loop = this.loop;
    this._audioEl.playbackRate = this.playbackRate;
    if (this.destinationNode && this._audioElNode) {
      try { this._audioElNode.disconnect(); } catch {}
      this._audioElNode.connect(this.destinationNode);
    }
  }

  async loadFile(file, opts = {}) {
    if (this._disposed) throw new Error('ReferenceTrackPlayer has been disposed.');
    if (!file || typeof file.arrayBuffer !== 'function') {
      throw new Error('Expected a File or Blob with arrayBuffer().');
    }
    const buf = await file.arrayBuffer();
    return this.loadArrayBuffer(buf, {
      fileName: file.name || opts.fileName || '',
      mimeType: file.type || opts.mimeType || '',
      autoPlay: opts.autoPlay === true,
      file,
    });
  }

  async loadArrayBuffer(arrayBuffer, { fileName = '', mimeType = '', autoPlay = false, file = null } = {}) {
    if (this._disposed) throw new Error('ReferenceTrackPlayer has been disposed.');
    const bytes = toUint8View(arrayBuffer);
    if (!bytes || bytes.byteLength === 0) {
      throw new Error('Cannot load empty audio buffer.');
    }
    const token = ++this._loadToken;
    const rawBuf = arrayBuffer instanceof ArrayBuffer
      ? arrayBuffer
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    this.stop();
    this._teardownElement();
    this.clearABLoop();

    const meta = parseAudioFileMetadata(bytes, fileName);
    let audioBuffer = null;
    let channelArrays = null;
    let usedElement = false;

    if (this.audioCtx && typeof this.audioCtx.decodeAudioData === 'function') {
      try {
        audioBuffer = await this.audioCtx.decodeAudioData(rawBuf.slice(0));
      } catch {
        audioBuffer = null;
      }
      if (token !== this._loadToken || this._disposed) return this.getState();
    }

    if (!audioBuffer) {
      try {
        const decoded = decodeWavBuffer(rawBuf);
        audioBuffer = buildAudioBufferFromDecoded(this.audioCtx, decoded);
        channelArrays = decoded.channels;
      } catch {
        audioBuffer = null;
      }
    }

    if (audioBuffer && !channelArrays) {
      const chCount = Math.max(0, audioBuffer.numberOfChannels || 0);
      channelArrays = [];
      for (let c = 0; c < chCount; c++) {
        if (typeof audioBuffer.getChannelData === 'function') {
          channelArrays.push(audioBuffer.getChannelData(c));
        }
      }
    }

    if (!audioBuffer) {
      const canUseElement = typeof Audio !== 'undefined'
        && typeof URL !== 'undefined'
        && typeof URL.createObjectURL === 'function'
        && (file || typeof Blob !== 'undefined')
        && this.audioCtx
        && typeof this.audioCtx.createMediaElementSource === 'function';
      if (!canUseElement) {
        throw new Error(`Unable to decode audio track "${fileName || meta.format}".`);
      }
      const blob = file || new Blob([rawBuf], { type: mimeType || 'audio/flac' });
      this._attachMediaElement(blob);
      usedElement = true;
    }

    if (token !== this._loadToken || this._disposed) return this.getState();

    this._useElement = usedElement;
    this.buffer = audioBuffer;
    if (audioBuffer) {
      if (!meta.sampleRate && audioBuffer.sampleRate) meta.sampleRate = audioBuffer.sampleRate;
      if (!meta.channels && audioBuffer.numberOfChannels) meta.channels = audioBuffer.numberOfChannels;
      this.duration = Number.isFinite(audioBuffer.duration)
        ? audioBuffer.duration
        : (audioBuffer.sampleRate > 0 ? audioBuffer.length / audioBuffer.sampleRate : 0);
      this.waveformPeaks = computeWaveformPeaks(channelArrays, DEFAULT_PEAK_BUCKETS);
    } else {
      this.duration = Number.isFinite(this._audioEl?.duration) ? this._audioEl.duration : 0;
      this.waveformPeaks.fill(0);
    }

    this.metadata = meta;
    this.loaded = true;
    this.playing = false;
    this._offsetSec = 0;
    this._startCtxTime = 0;
    this._emitState();

    if (autoPlay) {
      this.play();
    }
    return this.getState();
  }

  getCurrentTime() {
    if (!this.loaded) return 0;
    if (this._useElement && this._audioEl) {
      const t = Number(this._audioEl.currentTime);
      if (!Number.isFinite(t) || t < 0) return 0;
      return this.duration > 0 ? Math.min(this.duration, t) : t;
    }
    if (!this.playing) {
      return this.duration > 0 ? Math.max(0, Math.min(this.duration, this._offsetSec)) : Math.max(0, this._offsetSec);
    }
    const elapsed = Math.max(0, this._now() - this._startCtxTime) * this.playbackRate;
    const raw = this._offsetSec + elapsed;
    if (this.abLoopActive && this.loopA !== null && this.loopB !== null && this.loopB > this.loopA) {
      if (raw >= this.loopA) {
        const span = this.loopB - this.loopA;
        return this.loopA + ((raw - this.loopA) % span);
      }
      return raw;
    }
    if (this.duration > 0) {
      return this.loop ? (raw % this.duration) : Math.min(this.duration, raw);
    }
    return raw;
  }

  play() {
    if (this._disposed || !this.loaded) return false;
    if (this.playing) return true;

    if (this.audioCtx && this.audioCtx.state === 'suspended' && typeof this.audioCtx.resume === 'function') {
      try { this.audioCtx.resume().catch?.(() => {}); } catch {}
    }

    if (this._useElement && this._audioEl) {
      if (this.destinationNode && this._audioElNode) {
        try { this._audioElNode.disconnect(); } catch {}
        this._audioElNode.connect(this.destinationNode);
      }
      this._audioEl.loop = this.loop;
      this._audioEl.playbackRate = this.playbackRate;
      if (this._offsetSec > 0 && Number.isFinite(this._offsetSec)) {
        try { this._audioEl.currentTime = this._offsetSec; } catch {}
      }
      this.playing = true;
      try {
        const p = this._audioEl.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
      this._emitState();
      return true;
    }

    if (!this.buffer || !this.audioCtx || typeof this.audioCtx.createBufferSource !== 'function') {
      return false;
    }

    this._teardownSourceNode();
    const src = this.audioCtx.createBufferSource();
    src.buffer = this.buffer;
    if (src.playbackRate && typeof src.playbackRate === 'object') {
      src.playbackRate.value = this.playbackRate;
    } else {
      src.playbackRate = this.playbackRate;
    }
    if (this.destinationNode && typeof src.connect === 'function') {
      src.connect(this.destinationNode);
    }

    const offset = this.duration > 0
      ? Math.max(0, Math.min(this.duration, this._offsetSec >= this.duration ? 0 : this._offsetSec))
      : 0;
    this._offsetSec = offset;
    this._startCtxTime = this._now();
    this.sourceNode = src;
    this._syncSourceLoop();
    this.playing = true;

    src.onended = () => {
      if (this.sourceNode !== src) return;
      this.sourceNode = null;
      if (this.abLoopActive || this.loop || this.repeatMode === 'one') return;
      if (this.queue.length > 0 && this.queueIndex >= 0) {
        this.next({ autoPlay: true, naturalEnd: true }).catch(() => {});
        return;
      }
      this.playing = false;
      this._offsetSec = 0;
      this._emitState();
    };

    if (typeof src.start === 'function') {
      src.start(0, offset);
    }
    this._emitState();
    return true;
  }

  pause() {
    if (!this.loaded || !this.playing) return false;
    this._offsetSec = this.getCurrentTime();
    if (this._useElement && this._audioEl) {
      try { this._audioEl.pause(); } catch {}
    } else {
      this._teardownSourceNode();
    }
    this.playing = false;
    this._emitState();
    return true;
  }

  togglePlayPause() {
    if (!this.loaded) return false;
    if (this.playing) {
      this.pause();
      return false;
    }
    return this.play();
  }

  seek(timeSec) {
    if (!this.loaded) return 0;
    const raw = Number(timeSec);
    const clamped = Number.isFinite(raw)
      ? Math.max(0, this.duration > 0 ? Math.min(this.duration, raw) : raw)
      : 0;
    this._offsetSec = clamped;

    if (this._useElement && this._audioEl) {
      try { this._audioEl.currentTime = clamped; } catch {}
      this._emitState();
      return clamped;
    }

    if (this.playing) {
      this._teardownSourceNode();
      this.playing = false;
      this.play();
      return clamped;
    }

    this._emitState();
    return clamped;
  }

  seekNormalized(norm01) {
    const n = Number(norm01);
    const clamped = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
    return this.seek(clamped * this.duration);
  }

  setLoop(enabled) {
    this.loop = Boolean(enabled);
    if (this.loop) {
      this.repeatMode = 'one';
    } else if (this.repeatMode === 'one') {
      this.repeatMode = 'off';
    }
    if (this._useElement && this._audioEl) {
      this._audioEl.loop = this.loop;
    }
    this._syncSourceLoop();
    this._emitState();
    return this.loop;
  }

  setPlaybackRate(rate) {
    const n = Number(rate);
    const clamped = Number.isFinite(n) ? Math.max(0.25, Math.min(4.0, n)) : 1.0;
    if (this.playing && !this._useElement) {
      this._offsetSec = this.getCurrentTime();
      this._startCtxTime = this._now();
    }
    this.playbackRate = clamped;
    if (this._useElement && this._audioEl) {
      this._audioEl.playbackRate = clamped;
    }
    if (this.sourceNode) {
      if (this.sourceNode.playbackRate && typeof this.sourceNode.playbackRate === 'object') {
        this.sourceNode.playbackRate.value = clamped;
      } else {
        this.sourceNode.playbackRate = clamped;
      }
    }
    this._emitState();
    return this.playbackRate;
  }

  stop() {
    if (this._useElement && this._audioEl) {
      try { this._audioEl.pause(); } catch {}
      try { this._audioEl.currentTime = 0; } catch {}
    }
    this._teardownSourceNode();
    this.playing = false;
    this._offsetSec = 0;
    this._startCtxTime = 0;
    this._emitState();
  }

  dispose() {
    this._disposed = true;
    this._loadToken++;
    this._teardownSourceNode();
    this._teardownElement();
    this.playing = false;
    this.loaded = false;
    this.buffer = null;
    this.queue = [];
    this.queueIndex = -1;
    this._shuffleOrder = [];
    this.loopA = null;
    this.loopB = null;
    this.abLoopActive = false;
    this.duration = 0;
    this._offsetSec = 0;
    this.onStateChange = null;
    this.destinationNode = null;
    this.audioCtx = null;
  }

  getState(outObj = null) {
    const target = outObj || {
      loaded: false,
      playing: false,
      loop: false,
      currentTime: 0,
      duration: 0,
      progress: 0,
      title: '',
      artist: '',
      album: '',
      displayTitle: '',
      format: '',
      sampleRate: 0,
      bitDepth: 0,
      channels: 0,
      waveformPeaks: this.waveformPeaks,
      queueLength: 0,
      queueIndex: -1,
      shuffle: false,
      repeatMode: 'off',
      loopA: null,
      loopB: null,
      abLoopActive: false,
    };
    const cur = this.getCurrentTime();
    const dur = this.duration > 0 ? this.duration : 0;
    const m = this.metadata;
    target.loaded = this.loaded;
    target.playing = this.playing;
    target.loop = this.loop;
    target.currentTime = cur;
    target.duration = dur;
    target.progress = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
    target.title = m.title;
    target.artist = m.artist;
    target.album = m.album;
    target.displayTitle = m.displayTitle;
    target.format = m.format;
    target.sampleRate = m.sampleRate;
    target.bitDepth = m.bitDepth;
    target.channels = m.channels;
    target.waveformPeaks = this.waveformPeaks;
    target.queueLength = this.queue.length;
    target.queueIndex = this.queueIndex;
    target.shuffle = this.shuffle;
    target.repeatMode = this.repeatMode;
    target.loopA = this.loopA;
    target.loopB = this.loopB;
    target.abLoopActive = this.abLoopActive;
    return target;
  }
}
