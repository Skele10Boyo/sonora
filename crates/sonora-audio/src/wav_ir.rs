use std::io::{Cursor, Read, Seek};
use std::path::Path;

use hound::{SampleFormat, WavReader};
use sonora_core::{fin0, flush_denorm_f32};

pub const MAX_IR_DURATION_SEC: f32 = 4.0;
const MIN_SUPPORTED_SR: u32 = 4_000;
const MAX_SUPPORTED_SR: u32 = 768_000;

/// Decoded, resampled, Parseval-normalized True-Stereo impulse response (`LL, LR, RL, RR`).
#[derive(Clone, Debug)]
pub struct TrueStereoIr {
    pub sample_rate: u32,
    pub ll: Vec<f32>,
    pub lr: Vec<f32>,
    pub rl: Vec<f32>,
    pub rr: Vec<f32>,
}

impl TrueStereoIr {
    pub fn len(&self) -> usize {
        self.ll.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ll.is_empty()
    }

    /// Normalizes the 4-channel matrix to unit energy (Parseval L2 norm) and clamps
    /// duration safely to `MAX_IR_DURATION_SEC`.
    pub fn normalize_and_clamp(&mut self) {
        let max_len = ((MAX_IR_DURATION_SEC * self.sample_rate as f32).round() as usize).max(1);
        self.ll.truncate(max_len);
        self.lr.truncate(max_len);
        self.rl.truncate(max_len);
        self.rr.truncate(max_len);

        let mut energy_l = 0.0_f64;
        let mut energy_r = 0.0_f64;
        for i in 0..self.ll.len() {
            let ll = fin0(self.ll[i]) as f64;
            let lr = fin0(self.lr[i]) as f64;
            let rl = fin0(self.rl[i]) as f64;
            let rr = fin0(self.rr[i]) as f64;
            self.ll[i] = flush_denorm_f32(ll as f32);
            self.lr[i] = flush_denorm_f32(lr as f32);
            self.rl[i] = flush_denorm_f32(rl as f32);
            self.rr[i] = flush_denorm_f32(rr as f32);
            energy_l += ll * ll + rl * rl;
            energy_r += lr * lr + rr * rr;
        }
        let rms_norm = ((0.5 * (energy_l + energy_r)).sqrt()).max(1.0e-6);
        let inv = (1.0 / rms_norm) as f32;
        for i in 0..self.ll.len() {
            self.ll[i] = flush_denorm_f32(self.ll[i] * inv);
            self.lr[i] = flush_denorm_f32(self.lr[i] * inv);
            self.rl[i] = flush_denorm_f32(self.rl[i] * inv);
            self.rr[i] = flush_denorm_f32(self.rr[i] * inv);
        }
    }
}

#[derive(Debug)]
pub enum WavIrError {
    Io(std::io::Error),
    Wav(hound::Error),
    UnsupportedChannelCount(u16),
    UnsupportedSampleRate(u32),
    EmptyData,
}

impl std::fmt::Display for WavIrError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(e) => write!(f, "IR IO error: {e}"),
            Self::Wav(e) => write!(f, "IR WAV decode error: {e}"),
            Self::UnsupportedChannelCount(ch) => {
                write!(f, "unsupported WAV IR channel count {ch} (expected 1, 2, or 4)")
            }
            Self::UnsupportedSampleRate(sr) => write!(f, "unsupported WAV IR sample rate {sr} Hz"),
            Self::EmptyData => write!(f, "WAV IR contains zero audio frames"),
        }
    }
}

impl std::error::Error for WavIrError {}

/// Loader for 1-ch (mono), 2-ch (stereo), and 4-ch True-Stereo (`LL, LR, RL, RR`) WAV IRs.
/// Supports PCM 8/16/24/32-bit, IEEE Float 32-bit, and `WAVE_FORMAT_EXTENSIBLE` via `hound`,
/// plus 64-bit IEEE Float WAV fallback.
pub struct WavIrLoader;

impl WavIrLoader {
    pub fn load_from_path(path: impl AsRef<Path>, target_sr: u32) -> Result<TrueStereoIr, WavIrError> {
        let bytes = std::fs::read(path).map_err(WavIrError::Io)?;
        Self::load_from_bytes(&bytes, target_sr)
    }

    pub fn load_from_bytes(bytes: &[u8], target_sr: u32) -> Result<TrueStereoIr, WavIrError> {
        let reader = match WavReader::new(Cursor::new(bytes)) {
            Ok(r) => r,
            Err(e) => {
                // Support 64-bit IEEE float WAVs which hound rejects.
                if let Some(ir) = try_parse_f64_wav(bytes, target_sr) {
                    return Ok(ir);
                }
                return Err(WavIrError::Wav(e));
            }
        };
        Self::decode_reader(reader, target_sr)
    }

    fn decode_reader<R: Read + Seek>(
        mut reader: WavReader<R>,
        target_sr: u32,
    ) -> Result<TrueStereoIr, WavIrError> {
        let spec = reader.spec();
        if spec.channels != 1 && spec.channels != 2 && spec.channels != 4 {
            return Err(WavIrError::UnsupportedChannelCount(spec.channels));
        }
        if spec.sample_rate < MIN_SUPPORTED_SR || spec.sample_rate > MAX_SUPPORTED_SR {
            return Err(WavIrError::UnsupportedSampleRate(spec.sample_rate));
        }

        let ch = spec.channels as usize;
        let max_src_frames = (MAX_IR_DURATION_SEC * spec.sample_rate as f32).round() as usize;
        let mut raw_ch: Vec<Vec<f32>> = vec![Vec::new(); ch];

        match spec.sample_format {
            SampleFormat::Float => {
                let mut frame = 0usize;
                for (idx, s) in reader.samples::<f32>().enumerate() {
                    let v = fin0(s.map_err(WavIrError::Wav)?);
                    raw_ch[idx % ch].push(v);
                    if idx % ch == ch - 1 {
                        frame += 1;
                        if frame >= max_src_frames {
                            break;
                        }
                    }
                }
            }
            SampleFormat::Int => {
                let scale = if spec.bits_per_sample <= 8 {
                    1.0 / 128.0
                } else {
                    1.0 / ((1_i64 << (spec.bits_per_sample.saturating_sub(1))) as f64)
                };
                let mut frame = 0usize;
                for (idx, s) in reader.samples::<i32>().enumerate() {
                    let raw = s.map_err(WavIrError::Wav)? as f64;
                    let v = fin0((raw * scale) as f32);
                    raw_ch[idx % ch].push(v);
                    if idx % ch == ch - 1 {
                        frame += 1;
                        if frame >= max_src_frames {
                            break;
                        }
                    }
                }
            }
        }

        let min_len = raw_ch.iter().map(|c| c.len()).min().unwrap_or(0);
        if min_len == 0 {
            return Err(WavIrError::EmptyData);
        }
        for c in &mut raw_ch {
            c.truncate(min_len);
        }

        let mut ir = build_true_stereo_from_channels(raw_ch, spec.sample_rate, target_sr);
        ir.normalize_and_clamp();
        Ok(ir)
    }
}

fn build_true_stereo_from_channels(
    mut raw_ch: Vec<Vec<f32>>,
    src_sr: u32,
    target_sr: u32,
) -> TrueStereoIr {
    let ch = raw_ch.len();
    for c in &mut raw_ch {
        if src_sr != target_sr {
            *c = resample_linear(c, src_sr, target_sr);
        }
    }
    let len = raw_ch[0].len();
    match ch {
        1 => {
            let m = raw_ch.remove(0);
            TrueStereoIr {
                sample_rate: target_sr,
                ll: m.clone(),
                lr: vec![0.0; len],
                rl: vec![0.0; len],
                rr: m,
            }
        }
        2 => {
            let l = raw_ch.remove(0);
            let r = raw_ch.remove(0);
            TrueStereoIr {
                sample_rate: target_sr,
                ll: l,
                lr: vec![0.0; len],
                rl: vec![0.0; len],
                rr: r,
            }
        }
        _ => {
            let ll = raw_ch.remove(0);
            let lr = raw_ch.remove(0);
            let rl = raw_ch.remove(0);
            let rr = raw_ch.remove(0);
            TrueStereoIr {
                sample_rate: target_sr,
                ll,
                lr,
                rl,
                rr,
            }
        }
    }
}

fn resample_linear(src: &[f32], src_sr: u32, dst_sr: u32) -> Vec<f32> {
    if src.is_empty() || src_sr == 0 || dst_sr == 0 {
        return Vec::new();
    }
    let ratio = src_sr as f64 / dst_sr as f64;
    let out_len = ((src.len() as f64) * (dst_sr as f64 / src_sr as f64))
        .round()
        .max(1.0) as usize;
    let max_out = (MAX_IR_DURATION_SEC * dst_sr as f32).round() as usize;
    let final_len = out_len.min(max_out);
    let mut out = Vec::with_capacity(final_len);
    for i in 0..final_len {
        let pos = i as f64 * ratio;
        let idx = pos.floor() as usize;
        let frac = (pos - idx as f64) as f32;
        let s0 = src.get(idx).copied().unwrap_or(0.0);
        let s1 = src.get(idx + 1).copied().unwrap_or(s0);
        out.push(fin0(s0 + (s1 - s0) * frac));
    }
    out
}

fn try_parse_f64_wav(bytes: &[u8], target_sr: u32) -> Option<TrueStereoIr> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut offset = 12usize;
    let mut fmt: Option<(u16, u16, u32, u16, u16)> = None;
    let mut data: Option<&[u8]> = None;

    while offset + 8 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().ok()?) as usize;
        let start = offset + 8;
        let end = start.checked_add(size)?;
        if end > bytes.len() {
            return None;
        }
        if id == b"fmt " && size >= 16 {
            let tag = u16::from_le_bytes([bytes[start], bytes[start + 1]]);
            let ch = u16::from_le_bytes([bytes[start + 2], bytes[start + 3]]);
            let sr = u32::from_le_bytes(bytes[start + 4..start + 8].try_into().ok()?);
            let align = u16::from_le_bytes([bytes[start + 12], bytes[start + 13]]);
            let bps = u16::from_le_bytes([bytes[start + 14], bytes[start + 15]]);
            let eff_tag = if tag == 0xfffe && size >= 40 {
                u16::from_le_bytes([bytes[start + 24], bytes[start + 25]])
            } else {
                tag
            };
            fmt = Some((eff_tag, ch, sr, align, bps));
        } else if id == b"data" {
            data = Some(&bytes[start..end]);
        }
        offset = end + (size & 1);
    }

    let (eff_tag, ch, sr, align, bps) = fmt?;
    let data = data?;
    if eff_tag != 3 || bps != 64 || (ch != 1 && ch != 2 && ch != 4) {
        return None;
    }
    if sr < MIN_SUPPORTED_SR || sr > MAX_SUPPORTED_SR {
        return None;
    }
    let ch_usize = ch as usize;
    let stride = (align as usize).max(ch_usize * 8);
    let max_src_frames = (MAX_IR_DURATION_SEC * sr as f32).round() as usize;
    let frames = (data.len() / stride).min(max_src_frames);
    if frames == 0 {
        return None;
    }
    let mut raw_ch = vec![Vec::with_capacity(frames); ch_usize];
    for f in 0..frames {
        let base = f * stride;
        for (c, chan_vec) in raw_ch.iter_mut().enumerate() {
            let off = base + c * 8;
            let val = f64::from_le_bytes(data[off..off + 8].try_into().ok()?);
            chan_vec.push(fin0(val as f32));
        }
    }
    let mut ir = build_true_stereo_from_channels(raw_ch, sr, target_sr);
    ir.normalize_and_clamp();
    Some(ir)
}
