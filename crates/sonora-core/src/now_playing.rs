use std::sync::atomic::{fence, AtomicU64, Ordering};

pub const NOW_PLAYING_CAP: usize = 64;

fn fold_char_to_hw_ascii(ch: char) -> Option<u8> {
    match ch {
        'a'..='z' => Some((ch as u8).to_ascii_uppercase()),
        ' ' | '\t' | '\n' | '\r' => Some(b' '),
        '!' | '"' | '#' | '$' | '%' | '&' | '\'' | '(' | ')' | '*' | '+' | ',' | '-' | '.'
        | '/' | '0'..='9' | ':' | ';' | '<' | '=' | '>' | '?' | '@' | 'A'..='Z' | '[' | '\\'
        | ']' | '^' | '_' => Some(ch as u8),
        'À'..='Å' | 'à'..='å' => Some(b'A'),
        'Ç' | 'ç' => Some(b'C'),
        'È'..='Ë' | 'è'..='ë' => Some(b'E'),
        'Ì'..='Ï' | 'ì'..='ï' => Some(b'I'),
        'Ñ' | 'ñ' => Some(b'N'),
        'Ò'..='Ö' | 'Ø' | 'ò'..='ö' | 'ø' => Some(b'O'),
        'Ù'..='Ü' | 'ù'..='ü' => Some(b'U'),
        'Ý' | 'ý' | 'ÿ' => Some(b'Y'),
        '–' | '—' | '−' | '·' | '•' => Some(b'-'),
        '’' | '‘' => Some(b'\''),
        '“' | '”' => Some(b'"'),
        _ => None,
    }
}

struct HwLabelWriter {
    buf: [u8; NOW_PLAYING_CAP],
    len: usize,
    pending_space: bool,
}

impl Default for HwLabelWriter {
    fn default() -> Self {
        Self {
            buf: [0; NOW_PLAYING_CAP],
            len: 0,
            pending_space: false,
        }
    }
}

impl HwLabelWriter {
    fn push_str(&mut self, s: &str) {
        for ch in s.chars() {
            if self.len >= NOW_PLAYING_CAP {
                break;
            }
            let Some(b) = fold_char_to_hw_ascii(ch) else {
                continue;
            };
            if b == b' ' {
                if self.len > 0 {
                    self.pending_space = true;
                }
                continue;
            }
            if self.pending_space {
                if self.len + 1 >= NOW_PLAYING_CAP {
                    break;
                }
                self.buf[self.len] = b' ';
                self.len += 1;
                self.pending_space = false;
            }
            self.buf[self.len] = b;
            self.len += 1;
        }
    }

    fn finish(mut self) -> ([u8; NOW_PLAYING_CAP], u8) {
        while self.len > 0 && matches!(self.buf[self.len - 1], b' ' | b'-') {
            self.len -= 1;
        }
        let mut start = 0usize;
        while start < self.len && matches!(self.buf[start], b' ' | b'-') {
            start += 1;
        }
        if start > 0 {
            let n = self.len - start;
            self.buf.copy_within(start..self.len, 0);
            self.len = n;
        }
        self.buf[self.len..].fill(0);
        (self.buf, self.len as u8)
    }
}

/// Sanitizes an arbitrary track label to uppercase hardware-safe printable ASCII (<= 64 bytes)
/// with zero heap allocations.
pub fn sanitize_hardware_track_label(raw: &str) -> ([u8; NOW_PLAYING_CAP], u8) {
    let mut w = HwLabelWriter::default();
    w.push_str(raw);
    w.finish()
}

/// Formats `"ARTIST - TITLE"` (or whichever field is non-empty) directly into a fixed 64-byte
/// uppercase hardware-safe ASCII buffer with zero heap allocations.
pub fn format_artist_title_hardware(artist: &str, title: &str) -> ([u8; NOW_PLAYING_CAP], u8) {
    let a = artist.trim();
    let t = title.trim();
    if a.is_empty() && t.is_empty() {
        return ([0; NOW_PLAYING_CAP], 0);
    }
    let mut w = HwLabelWriter::default();
    if !a.is_empty() && !t.is_empty() {
        w.push_str(a);
        w.push_str(" - ");
        w.push_str(t);
    } else if !a.is_empty() {
        w.push_str(a);
    } else {
        w.push_str(t);
    }
    w.finish()
}

/// Wait-free, lock-free fixed-capacity seqlock slot transferring the active track label
/// from the background metadata reader thread to audio and render loops with zero allocations.
pub struct NowPlayingSlot {
    seq: AtomicU64,
    words: [AtomicU64; 8],
    len: AtomicU64,
}

impl Default for NowPlayingSlot {
    fn default() -> Self {
        Self::new()
    }
}

impl NowPlayingSlot {
    pub const fn new() -> Self {
        Self {
            seq: AtomicU64::new(0),
            words: [
                AtomicU64::new(0),
                AtomicU64::new(0),
                AtomicU64::new(0),
                AtomicU64::new(0),
                AtomicU64::new(0),
                AtomicU64::new(0),
                AtomicU64::new(0),
                AtomicU64::new(0),
            ],
            len: AtomicU64::new(0),
        }
    }

    pub fn write(&self, bytes: [u8; NOW_PLAYING_CAP], len: u8) {
        let clamped_len = (len as usize).min(NOW_PLAYING_CAP);
        let mut clean = [0_u8; NOW_PLAYING_CAP];
        clean[..clamped_len].copy_from_slice(&bytes[..clamped_len]);

        let s = self.seq.load(Ordering::Relaxed);
        self.seq.store(s.wrapping_add(1), Ordering::Release);
        fence(Ordering::Release);
        for (i, word) in self.words.iter().enumerate() {
            let off = i * 8;
            let mut chunk = [0_u8; 8];
            chunk.copy_from_slice(&clean[off..off + 8]);
            word.store(u64::from_le_bytes(chunk), Ordering::Relaxed);
        }
        self.len.store(clamped_len as u64, Ordering::Relaxed);
        fence(Ordering::Release);
        self.seq.store(s.wrapping_add(2), Ordering::Release);
    }

    pub fn clear(&self) {
        self.write([0_u8; NOW_PLAYING_CAP], 0);
    }

    pub fn read(&self) -> ([u8; NOW_PLAYING_CAP], u8) {
        for _ in 0..8 {
            let s1 = self.seq.load(Ordering::Acquire);
            if s1 & 1 != 0 {
                continue;
            }
            let mut out = [0_u8; NOW_PLAYING_CAP];
            for (i, word) in self.words.iter().enumerate() {
                let off = i * 8;
                out[off..off + 8].copy_from_slice(&word.load(Ordering::Relaxed).to_le_bytes());
            }
            let len = (self.len.load(Ordering::Relaxed) as usize).min(NOW_PLAYING_CAP);
            fence(Ordering::Acquire);
            let s2 = self.seq.load(Ordering::Acquire);
            if s1 == s2 {
                out[len..].fill(0);
                return (out, len as u8);
            }
        }
        ([0_u8; NOW_PLAYING_CAP], 0)
    }
}
