use std::sync::atomic::{fence, AtomicU64, Ordering};

use crate::math::fin0;

pub const CQT_BINS: usize = 84;
pub const CHROMA_BINS: usize = 12;
pub const PHASE_CORR_BANDS: usize = 8;
pub const AZIMUTH_BANDS: usize = 16;
pub const PCM_RING_FRAMES: usize = 512;
pub const STEREO_PCM_1024: usize = 1024;
pub const PHASE_CORR_4_BANDS: usize = 4;
pub const AZIMUTH_HIST_BINS: usize = 64;
pub const ISO_31_BANDS: usize = 31;
pub const NOW_PLAYING_CAP: usize = 64;
pub const SILENCE_FLOOR_DB: f32 = -120.0;
pub const REASSIGNED_SPEC_BINS: usize = 512;
pub const REASSIGNED_F_MIN_HZ: f32 = 20.0;
pub const REASSIGNED_F_MAX_HZ: f32 = 20_000.0;

#[inline]
pub fn reassigned_bin_freq_hz(bin: usize) -> f32 {
    let idx = bin.min(REASSIGNED_SPEC_BINS - 1) as f32;
    REASSIGNED_F_MIN_HZ
        * (REASSIGNED_F_MAX_HZ / REASSIGNED_F_MIN_HZ).powf(idx / (REASSIGNED_SPEC_BINS - 1) as f32)
}

#[inline]
pub fn freq_to_reassigned_bin_f32(freq_hz: f32) -> f32 {
    if !freq_hz.is_finite() || freq_hz <= REASSIGNED_F_MIN_HZ {
        0.0
    } else {
        let ratio = (REASSIGNED_F_MAX_HZ / REASSIGNED_F_MIN_HZ).ln();
        (((freq_hz.min(REASSIGNED_F_MAX_HZ) / REASSIGNED_F_MIN_HZ).ln() / ratio)
            * (REASSIGNED_SPEC_BINS - 1) as f32)
            .clamp(0.0, (REASSIGNED_SPEC_BINS - 1) as f32)
    }
}

pub const ISO_31_CENTERS_HZ: [f32; ISO_31_BANDS] = [
    20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0,
    160.0, 200.0, 250.0, 315.0, 400.0, 500.0,
    630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0,
    2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0, 10_000.0, 12_500.0, 16_000.0, 20_000.0,
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum ChordQuality {
    #[default]
    None,
    Major,
    Minor,
    Diminished,
    Augmented,
}

/// Pure fixed-array acoustic analysis frame published lock-free via `TripleBuffer`.
/// Zero heap pointers (`Vec`/`String`) so snapshots publish in constant time.
#[derive(Clone, Copy, Debug)]
pub struct AudioFrameSnapshot {
    pub frame_seq: u64,
    pub sample_rate: u32,
    pub dsp_bypass: bool,

    // Dual-resolution fused FFT logarithmic bands (20 Hz .. 20 kHz, normalized [0, 1])
    pub bands_64_l: [f32; 64],
    pub bands_64_r: [f32; 64],
    pub bands_64_mid: [f32; 64],
    pub bands_64_side: [f32; 64],

    pub bands_128_l: [f32; 128],
    pub bands_128_r: [f32; 128],
    pub bands_128_mid: [f32; 128],
    pub bands_128_side: [f32; 128],

    pub bands_512_l: [f32; 512],
    pub bands_512_r: [f32; 512],
    pub bands_512_mid: [f32; 512],
    pub bands_512_side: [f32; 512],

    // Latest stereo time-domain waveform
    pub waveform_512_l: [f32; 512],
    pub waveform_512_r: [f32; 512],

    // Sample-accurate unwindowed stereo PCM ring & rising-edge zero-crossing trigger index
    pub pcm_lr: [[f32; 2]; PCM_RING_FRAMES],
    pub trigger_offset: u32,

    // 1024-pair unmixed stereo PCM window & mastering goniometer metrology
    pub stereo_pcm_1024: [[f32; 2]; STEREO_PCM_1024],
    pub phase_corr_4: [f32; PHASE_CORR_4_BANDS],
    pub rms_l: f32,
    pub rms_r: f32,
    pub rms_mid: f32,
    pub rms_side: f32,
    pub peak_l: f32,
    pub peak_r: f32,
    pub peak_mid: f32,
    pub peak_side: f32,
    pub azimuth_64: [f32; AZIMUTH_HIST_BINS],

    // 84-bin Constant-Q Transform (C1 32.70 Hz .. B7 3951.07 Hz, 12 bins/oct)
    pub cqt_84: [f32; CQT_BINS],
    pub cqt_harmonic_84: [f32; CQT_BINS],
    pub cqt_percussive_84: [f32; CQT_BINS],

    // Multi-rate IEC 61260 Class-1 1/3-octave linear amplitude envelopes & real-time HPSS
    pub iso31_l: [f32; ISO_31_BANDS],
    pub iso31_r: [f32; ISO_31_BANDS],
    pub iso31_mid: [f32; ISO_31_BANDS],
    pub harmonic_energy_31: [f32; ISO_31_BANDS],
    pub percussive_energy_31: [f32; ISO_31_BANDS],
    pub transient_punch: f32,

    // Live WASAPI / cpal stream hardware telemetry & Now-Playing fixed-capacity label
    pub stream_sample_rate_hz: u32,
    pub stream_bits_per_sample: u8,
    pub stream_is_float: bool,
    pub stream_is_loopback: bool,
    pub now_playing_utf8: [u8; NOW_PLAYING_CAP],
    pub now_playing_len: u8,

    // Octave-folded chroma & key/chord detection
    pub chroma_12: [f32; CHROMA_BINS],
    pub dominant_key_root: u8,
    pub dominant_key_minor: bool,
    pub key_confidence: f32,
    pub dominant_chord_root: u8,
    pub dominant_chord_quality: ChordQuality,
    pub chord_confidence: f32,

    // Tempo & beat-phase PLL
    pub bpm: f32,
    pub beat_phase: f32,
    pub downbeat_pulse: f32,

    // HPSS, ballistics & stereo field
    pub fast_transient: f32,
    pub punch_groove: f32,
    pub macro_envelope: f32,
    pub harmonic_energy: f32,
    pub percussive_energy: f32,
    pub spectral_centroid_hz: f32,
    pub crest_factor_db: f32,
    pub haas_azimuth_rad: f32,
    pub azimuth_16: [f32; AZIMUTH_BANDS],
    pub side_ratio_16: [f32; AZIMUTH_BANDS],
    pub phase_corr_8: [f32; PHASE_CORR_BANDS],

    // ITU-R BS.1770-4 K-weighted Loudness & True Peak
    pub momentary_lufs: f32,
    pub short_term_lufs: f32,
    pub integrated_lufs: f32,
    pub lra_lu: f32,
    pub true_peak_dbfs: f32,

    // Multi-resolution frequency-reassigned 512-bin log spectrogram (20 Hz .. 20 kHz)
    pub spec_reassigned_dbfs: [f32; REASSIGNED_SPEC_BINS],
    pub spec_raw_dbfs: [f32; REASSIGNED_SPEC_BINS],
    pub spec_ms_balance: [f32; REASSIGNED_SPEC_BINS],
    pub spec_peak_hold_dbfs: [f32; REASSIGNED_SPEC_BINS],
    pub reassigned_centroid_hz: f32,
    pub spectral_crest_db: f32,
    pub reassigned_peak_hz: f32,
    pub reassigned_ms_width: f32,
}

impl Default for AudioFrameSnapshot {
    fn default() -> Self {
        Self {
            frame_seq: 0,
            sample_rate: 48_000,
            dsp_bypass: true,

            bands_64_l: [0.0; 64],
            bands_64_r: [0.0; 64],
            bands_64_mid: [0.0; 64],
            bands_64_side: [0.0; 64],

            bands_128_l: [0.0; 128],
            bands_128_r: [0.0; 128],
            bands_128_mid: [0.0; 128],
            bands_128_side: [0.0; 128],

            bands_512_l: [0.0; 512],
            bands_512_r: [0.0; 512],
            bands_512_mid: [0.0; 512],
            bands_512_side: [0.0; 512],

            waveform_512_l: [0.0; 512],
            waveform_512_r: [0.0; 512],

            pcm_lr: [[0.0; 2]; PCM_RING_FRAMES],
            trigger_offset: 0,

            stereo_pcm_1024: [[0.0; 2]; STEREO_PCM_1024],
            phase_corr_4: [0.0; PHASE_CORR_4_BANDS],
            rms_l: 0.0,
            rms_r: 0.0,
            rms_mid: 0.0,
            rms_side: 0.0,
            peak_l: 0.0,
            peak_r: 0.0,
            peak_mid: 0.0,
            peak_side: 0.0,
            azimuth_64: [0.0; AZIMUTH_HIST_BINS],

            cqt_84: [0.0; CQT_BINS],
            cqt_harmonic_84: [0.0; CQT_BINS],
            cqt_percussive_84: [0.0; CQT_BINS],

            iso31_l: [0.0; ISO_31_BANDS],
            iso31_r: [0.0; ISO_31_BANDS],
            iso31_mid: [0.0; ISO_31_BANDS],
            harmonic_energy_31: [0.0; ISO_31_BANDS],
            percussive_energy_31: [0.0; ISO_31_BANDS],
            transient_punch: 0.0,

            stream_sample_rate_hz: 48_000,
            stream_bits_per_sample: 32,
            stream_is_float: true,
            stream_is_loopback: true,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,

            chroma_12: [0.0; CHROMA_BINS],
            dominant_key_root: 0,
            dominant_key_minor: false,
            key_confidence: 0.0,
            dominant_chord_root: 0,
            dominant_chord_quality: ChordQuality::None,
            chord_confidence: 0.0,

            bpm: 0.0,
            beat_phase: 0.0,
            downbeat_pulse: 0.0,

            fast_transient: 0.0,
            punch_groove: 0.0,
            macro_envelope: 0.0,
            harmonic_energy: 0.0,
            percussive_energy: 0.0,
            spectral_centroid_hz: 0.0,
            crest_factor_db: 0.0,
            haas_azimuth_rad: 0.0,
            azimuth_16: [0.0; AZIMUTH_BANDS],
            side_ratio_16: [0.0; AZIMUTH_BANDS],
            phase_corr_8: [0.0; PHASE_CORR_BANDS],

            momentary_lufs: SILENCE_FLOOR_DB,
            short_term_lufs: SILENCE_FLOOR_DB,
            integrated_lufs: SILENCE_FLOOR_DB,
            lra_lu: 0.0,
            true_peak_dbfs: SILENCE_FLOOR_DB,

            spec_reassigned_dbfs: [SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS],
            spec_raw_dbfs: [SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS],
            spec_ms_balance: [0.0; REASSIGNED_SPEC_BINS],
            spec_peak_hold_dbfs: [SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS],
            reassigned_centroid_hz: 0.0,
            spectral_crest_db: 0.0,
            reassigned_peak_hz: 0.0,
            reassigned_ms_width: 0.0,
        }
    }
}

#[inline]
fn sanitize_slice(slice: &mut [f32], min: f32, max: f32) {
    for v in slice.iter_mut() {
        *v = fin0(*v).clamp(min, max);
    }
}

impl AudioFrameSnapshot {
    /// Returns the sanitized Now-Playing label slice (empty when idle/unavailable).
    #[inline]
    pub fn now_playing_str(&self) -> &str {
        let len = (self.now_playing_len as usize).min(NOW_PLAYING_CAP);
        std::str::from_utf8(&self.now_playing_utf8[..len]).unwrap_or("")
    }

    /// Writes a pre-sanitized Now-Playing byte buffer and length into this snapshot.
    #[inline]
    pub fn set_now_playing_bytes(&mut self, mut bytes: [u8; NOW_PLAYING_CAP], len: u8) {
        let mut n = (len as usize).min(NOW_PLAYING_CAP);
        while n > 0 && std::str::from_utf8(&bytes[..n]).is_err() {
            n -= 1;
        }
        bytes[n..].fill(0);
        self.now_playing_utf8 = bytes;
        self.now_playing_len = n as u8;
    }

    /// Sanitizes and range-clamps every float in this snapshot so no `NaN` or `Inf`
    /// can ever escape to the render thread or GPU textures.
    pub fn sanitize_in_place(&mut self) {
        sanitize_slice(&mut self.bands_64_l, 0.0, 1.0);
        sanitize_slice(&mut self.bands_64_r, 0.0, 1.0);
        sanitize_slice(&mut self.bands_64_mid, 0.0, 1.0);
        sanitize_slice(&mut self.bands_64_side, 0.0, 1.0);

        sanitize_slice(&mut self.bands_128_l, 0.0, 1.0);
        sanitize_slice(&mut self.bands_128_r, 0.0, 1.0);
        sanitize_slice(&mut self.bands_128_mid, 0.0, 1.0);
        sanitize_slice(&mut self.bands_128_side, 0.0, 1.0);

        sanitize_slice(&mut self.bands_512_l, 0.0, 1.0);
        sanitize_slice(&mut self.bands_512_r, 0.0, 1.0);
        sanitize_slice(&mut self.bands_512_mid, 0.0, 1.0);
        sanitize_slice(&mut self.bands_512_side, 0.0, 1.0);

        sanitize_slice(&mut self.waveform_512_l, -4.0, 4.0);
        sanitize_slice(&mut self.waveform_512_r, -4.0, 4.0);
        for pair in &mut self.pcm_lr {
            pair[0] = fin0(pair[0]).clamp(-4.0, 4.0);
            pair[1] = fin0(pair[1]).clamp(-4.0, 4.0);
        }
        self.trigger_offset = self.trigger_offset.min((PCM_RING_FRAMES - 1) as u32);

        for pair in &mut self.stereo_pcm_1024 {
            pair[0] = fin0(pair[0]).clamp(-4.0, 4.0);
            pair[1] = fin0(pair[1]).clamp(-4.0, 4.0);
        }
        sanitize_slice(&mut self.phase_corr_4, -1.0, 1.0);
        self.rms_l = fin0(self.rms_l).clamp(0.0, 4.0);
        self.rms_r = fin0(self.rms_r).clamp(0.0, 4.0);
        self.rms_mid = fin0(self.rms_mid).clamp(0.0, 4.0);
        self.rms_side = fin0(self.rms_side).clamp(0.0, 4.0);
        self.peak_l = fin0(self.peak_l).clamp(0.0, 4.0);
        self.peak_r = fin0(self.peak_r).clamp(0.0, 4.0);
        self.peak_mid = fin0(self.peak_mid).clamp(0.0, 4.0);
        self.peak_side = fin0(self.peak_side).clamp(0.0, 4.0);
        sanitize_slice(&mut self.azimuth_64, 0.0, 1.0);

        sanitize_slice(&mut self.cqt_84, 0.0, 1.0);
        sanitize_slice(&mut self.cqt_harmonic_84, 0.0, 1.0);
        sanitize_slice(&mut self.cqt_percussive_84, 0.0, 1.0);

        sanitize_slice(&mut self.iso31_l, 0.0, 4.0);
        sanitize_slice(&mut self.iso31_r, 0.0, 4.0);
        sanitize_slice(&mut self.iso31_mid, 0.0, 4.0);
        sanitize_slice(&mut self.harmonic_energy_31, 0.0, 4.0);
        sanitize_slice(&mut self.percussive_energy_31, 0.0, 4.0);
        self.transient_punch = fin0(self.transient_punch).clamp(0.0, 1.0);

        self.stream_sample_rate_hz = if self.stream_sample_rate_hz == 0 {
            self.sample_rate.max(8_000)
        } else {
            self.stream_sample_rate_hz.clamp(8_000, 768_000)
        };
        self.stream_bits_per_sample = match self.stream_bits_per_sample {
            16 | 24 | 32 => self.stream_bits_per_sample,
            _ => 32,
        };
        let mut np_len = (self.now_playing_len as usize).min(NOW_PLAYING_CAP);
        while np_len > 0 && std::str::from_utf8(&self.now_playing_utf8[..np_len]).is_err() {
            np_len -= 1;
        }
        self.now_playing_utf8[np_len..NOW_PLAYING_CAP].fill(0);
        self.now_playing_len = np_len as u8;

        sanitize_slice(&mut self.chroma_12, 0.0, 1.0);

        self.dominant_key_root %= 12;
        self.key_confidence = fin0(self.key_confidence).clamp(0.0, 1.0);
        self.dominant_chord_root %= 12;
        self.chord_confidence = fin0(self.chord_confidence).clamp(0.0, 1.0);

        self.bpm = fin0(self.bpm).clamp(0.0, 300.0);
        self.beat_phase = fin0(self.beat_phase).rem_euclid(1.0);
        self.downbeat_pulse = fin0(self.downbeat_pulse).clamp(0.0, 1.0);

        self.fast_transient = fin0(self.fast_transient).clamp(0.0, 1.0);
        self.punch_groove = fin0(self.punch_groove).clamp(0.0, 1.0);
        self.macro_envelope = fin0(self.macro_envelope).clamp(0.0, 1.0);
        self.harmonic_energy = fin0(self.harmonic_energy).clamp(0.0, 1.0);
        self.percussive_energy = fin0(self.percussive_energy).clamp(0.0, 1.0);
        self.spectral_centroid_hz = fin0(self.spectral_centroid_hz).clamp(0.0, 24_000.0);
        self.crest_factor_db = fin0(self.crest_factor_db).clamp(0.0, 60.0);
        self.haas_azimuth_rad =
            fin0(self.haas_azimuth_rad).clamp(-std::f32::consts::FRAC_PI_2, std::f32::consts::FRAC_PI_2);

        sanitize_slice(&mut self.azimuth_16, -1.0, 1.0);
        sanitize_slice(&mut self.side_ratio_16, 0.0, 1.0);
        sanitize_slice(&mut self.phase_corr_8, -1.0, 1.0);

        self.momentary_lufs = if self.momentary_lufs.is_finite() {
            self.momentary_lufs.clamp(SILENCE_FLOOR_DB, 36.0)
        } else {
            SILENCE_FLOOR_DB
        };
        self.short_term_lufs = if self.short_term_lufs.is_finite() {
            self.short_term_lufs.clamp(SILENCE_FLOOR_DB, 36.0)
        } else {
            SILENCE_FLOOR_DB
        };
        self.integrated_lufs = if self.integrated_lufs.is_finite() {
            self.integrated_lufs.clamp(SILENCE_FLOOR_DB, 36.0)
        } else {
            SILENCE_FLOOR_DB
        };
        self.lra_lu = fin0(self.lra_lu).clamp(0.0, 60.0);
        self.true_peak_dbfs = if self.true_peak_dbfs.is_finite() {
            self.true_peak_dbfs.clamp(SILENCE_FLOOR_DB, 36.0)
        } else {
            SILENCE_FLOOR_DB
        };

        for slice in [
            &mut self.spec_reassigned_dbfs,
            &mut self.spec_raw_dbfs,
            &mut self.spec_peak_hold_dbfs,
        ] {
            for v in slice.iter_mut() {
                *v = if v.is_finite() {
                    v.clamp(SILENCE_FLOOR_DB, 0.0)
                } else {
                    SILENCE_FLOOR_DB
                };
            }
        }
        sanitize_slice(&mut self.spec_ms_balance, 0.0, 1.0);
        self.reassigned_centroid_hz = fin0(self.reassigned_centroid_hz).clamp(0.0, 24_000.0);
        self.spectral_crest_db = fin0(self.spectral_crest_db).clamp(0.0, 60.0);
        self.reassigned_peak_hz = fin0(self.reassigned_peak_hz).clamp(0.0, 24_000.0);
        self.reassigned_ms_width = fin0(self.reassigned_ms_width).clamp(0.0, 1.0);
    }

    /// Returns `true` iff every single float scalar and array element is finite.
    pub fn all_floats_finite(&self) -> bool {
        let slices: &[&[f32]] = &[
            &self.bands_64_l,
            &self.bands_64_r,
            &self.bands_64_mid,
            &self.bands_64_side,
            &self.bands_128_l,
            &self.bands_128_r,
            &self.bands_128_mid,
            &self.bands_128_side,
            &self.bands_512_l,
            &self.bands_512_r,
            &self.bands_512_mid,
            &self.bands_512_side,
            &self.waveform_512_l,
            &self.waveform_512_r,
            &self.cqt_84,
            &self.cqt_harmonic_84,
            &self.cqt_percussive_84,
            &self.iso31_l,
            &self.iso31_r,
            &self.iso31_mid,
            &self.harmonic_energy_31,
            &self.percussive_energy_31,
            &self.chroma_12,
            &self.azimuth_16,
            &self.side_ratio_16,
            &self.phase_corr_8,
            &self.phase_corr_4,
            &self.azimuth_64,
            &self.spec_reassigned_dbfs,
            &self.spec_raw_dbfs,
            &self.spec_ms_balance,
            &self.spec_peak_hold_dbfs,
        ];
        if !slices.iter().all(|s| s.iter().all(|v| v.is_finite())) {
            return false;
        }
        if !self.pcm_lr.iter().all(|p| p[0].is_finite() && p[1].is_finite()) {
            return false;
        }
        if !self
            .stereo_pcm_1024
            .iter()
            .all(|p| p[0].is_finite() && p[1].is_finite())
        {
            return false;
        }
        let scalars = [
            self.rms_l,
            self.rms_r,
            self.rms_mid,
            self.rms_side,
            self.peak_l,
            self.peak_r,
            self.peak_mid,
            self.peak_side,
            self.transient_punch,
            self.key_confidence,
            self.chord_confidence,
            self.bpm,
            self.beat_phase,
            self.downbeat_pulse,
            self.fast_transient,
            self.punch_groove,
            self.macro_envelope,
            self.harmonic_energy,
            self.percussive_energy,
            self.spectral_centroid_hz,
            self.crest_factor_db,
            self.haas_azimuth_rad,
            self.momentary_lufs,
            self.short_term_lufs,
            self.integrated_lufs,
            self.lra_lu,
            self.true_peak_dbfs,
            self.reassigned_centroid_hz,
            self.spectral_crest_db,
            self.reassigned_peak_hz,
            self.reassigned_ms_width,
        ];
        scalars.iter().all(|v| v.is_finite())
    }
}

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
