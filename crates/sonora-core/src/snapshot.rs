use crate::math::fin0;

pub const CQT_BINS: usize = 84;
pub const CHROMA_BINS: usize = 12;
pub const PHASE_CORR_BANDS: usize = 8;
pub const AZIMUTH_BANDS: usize = 16;
pub const PCM_RING_FRAMES: usize = 512;
pub const SILENCE_FLOOR_DB: f32 = -120.0;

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
#[derive(Clone, Debug)]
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

    // 84-bin Constant-Q Transform (C1 32.70 Hz .. B7 3951.07 Hz, 12 bins/oct)
    pub cqt_84: [f32; CQT_BINS],
    pub cqt_harmonic_84: [f32; CQT_BINS],
    pub cqt_percussive_84: [f32; CQT_BINS],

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

            cqt_84: [0.0; CQT_BINS],
            cqt_harmonic_84: [0.0; CQT_BINS],
            cqt_percussive_84: [0.0; CQT_BINS],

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

        sanitize_slice(&mut self.cqt_84, 0.0, 1.0);
        sanitize_slice(&mut self.cqt_harmonic_84, 0.0, 1.0);
        sanitize_slice(&mut self.cqt_percussive_84, 0.0, 1.0);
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
            &self.chroma_12,
            &self.azimuth_16,
            &self.side_ratio_16,
            &self.phase_corr_8,
        ];
        if !slices.iter().all(|s| s.iter().all(|v| v.is_finite())) {
            return false;
        }
        if !self.pcm_lr.iter().all(|p| p[0].is_finite() && p[1].is_finite()) {
            return false;
        }
        let scalars = [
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
        ];
        scalars.iter().all(|v| v.is_finite())
    }
}
