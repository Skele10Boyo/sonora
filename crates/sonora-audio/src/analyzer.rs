use std::f64::consts::PI;
use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{RealFftPlanner, RealToComplex};
use sonora_core::{
    fin0, flush_denorm_f64, AudioFrameSnapshot, NowPlayingSlot, TripleBufferWriter, AZIMUTH_BANDS,
    CHROMA_BINS, CQT_BINS, PHASE_CORR_BANDS, STEREO_PCM_1024,
};

use crate::analyzer_helpers::{
    build_analysis_windows, build_chord_templates, build_key_templates, build_log_band_ranges,
    compute_cqt_hpss_and_azimuth, compute_rising_trigger_offset, detect_chord, detect_key,
    estimate_haas_itd_rad, estimate_tempo_bpm, map_log_bands, LogBandMap,
};
pub use crate::analyzer_meters::{cqt_bin_freq_hz, freq_to_cqt_bin};
use crate::analyzer_meters::AlignedCqtBank;
use crate::loudness_metrology::LoudnessMasteringMeter;
use crate::multirate_iec61260::MultirateIec61260Bank;
use crate::scope_trigger::ScopeTriggerEngine;
use crate::spectral_reassignment::SpectralReassignmentAnalyzer;
use crate::stereo_metrology::StereoMasteringMeter;

pub const FFT_FAST_SIZE: usize = 1024;
pub const FFT_FAST_BINS: usize = FFT_FAST_SIZE / 2 + 1;
pub const FFT_SUB_SIZE: usize = 8192;
pub const FFT_SUB_BINS: usize = FFT_SUB_SIZE / 2 + 1;
const HIST_MASK: usize = FFT_SUB_SIZE - 1;
const ONSET_CAP: usize = 512;
const ANALYSIS_HOP: usize = 256;

/// Complete lock-free, zero-allocation visual audio analyzer publishing `AudioFrameSnapshot`
/// to a wait-free `TripleBufferWriter`.
pub struct AudioAnalyzer {
    sr: f64,
    sr_u32: u32,
    writer: TripleBufferWriter<AudioFrameSnapshot>,
    frame_seq: u64,
    dsp_bypass_flag: bool,

    // Stereo history ring (8192 samples)
    hist_l: Box<[f32; FFT_SUB_SIZE]>,
    hist_r: Box<[f32; FFT_SUB_SIZE]>,
    hist_pos: usize,
    samples_since_hop: usize,

    // Dual-resolution FFT plans & pre-allocated scratch buffers
    fft_fast: Arc<dyn RealToComplex<f32>>,
    fft_sub: Arc<dyn RealToComplex<f32>>,
    win_hann_1024: Box<[f32; FFT_FAST_SIZE]>,
    win_bh_8192: Box<[f32; FFT_SUB_SIZE]>,
    fast_in: Box<[f32; FFT_FAST_SIZE]>,
    sub_in: Box<[f32; FFT_SUB_SIZE]>,
    fast_spec_l: Box<[Complex<f32>; FFT_FAST_BINS]>,
    fast_spec_r: Box<[Complex<f32>; FFT_FAST_BINS]>,
    sub_spec_l: Box<[Complex<f32>; FFT_SUB_BINS]>,
    sub_spec_r: Box<[Complex<f32>; FFT_SUB_BINS]>,
    fast_scratch: Vec<Complex<f32>>,
    sub_scratch: Vec<Complex<f32>>,
    hann_scale: f64,
    bh_scale: f64,

    // Fused spectra scratch (4097 virtual bins mapped on 8192 grid)
    fused_l: Box<[f32; FFT_SUB_BINS]>,
    fused_r: Box<[f32; FFT_SUB_BINS]>,
    fused_mid: Box<[f32; FFT_SUB_BINS]>,
    fused_side: Box<[f32; FFT_SUB_BINS]>,

    // Precomputed logarithmic band bin ranges with sub-bin interpolation
    bands_64_range: [LogBandMap; 64],
    bands_128_range: [LogBandMap; 128],
    bands_512_range: [LogBandMap; 512],

    // SIMD-aligned 84-bin 3-stage CQT + HPSS horizontal sustain EMA
    cqt: Box<AlignedCqtBank>,
    cqt_raw: [f32; CQT_BINS],
    cqt_h_ema: [f32; CQT_BINS],

    // Krumhansl-Kessler 24 key templates + 48 triad chord templates
    key_templates: [[f64; CHROMA_BINS]; 24],
    chord_templates: [[f64; CHROMA_BINS]; 48],

    // Spectral flux & Tempo PLL
    prev_mag_fast: Box<[f32; FFT_FAST_BINS]>,
    onset_ring: Box<[f32; ONSET_CAP]>,
    onset_idx: usize,
    onset_fill: usize,
    hops_since_ac: usize,
    hop_rate: f64,
    bpm: f64,
    beat_phase: f64,
    downbeat_pulse: f64,
    prev_flux: f64,

    // Ballistics envelopes
    fast_transient: f64,
    punch_groove: f64,
    macro_envelope: f64,
    spectral_centroid_hz: f32,

    // Haas azimuth & 8-band stereo phase correlation
    haas_azimuth_rad: f64,
    phase_edges_hz: [f64; PHASE_CORR_BANDS + 1],
    phase_ll: [f64; PHASE_CORR_BANDS],
    phase_rr: [f64; PHASE_CORR_BANDS],
    phase_lr: [f64; PHASE_CORR_BANDS],

    // BS.1770-4 K-weighted loudness, LRA, PLR & 4x polyphase true-peak meter
    loudness_meter: Box<LoudnessMasteringMeter>,

    // Continuous digital-silence sample counter for true-zero decay after 80 ms
    silent_samples: u64,

    // 4-tier octave-decimated IEC 61260 Class-1 1/3-octave filterbank + HPSS
    iec31: Box<MultirateIec61260Bank>,

    // Zero-allocation 4-band TPT SVF phase correlometer, M/S level meter & 64-bin azimuth histogram
    stereo_meter: Box<StereoMasteringMeter>,

    // Zero-allocation 3-tier Auger-Flandrin frequency-reassigned 512-bin spectrogram analyzer
    spectral_reassignment: Box<SpectralReassignmentAnalyzer>,
    scope_trigger: Box<ScopeTriggerEngine>,

    // Live hardware stream format telemetry & optional lock-free Now-Playing slot
    stream_sample_rate_hz: u32,
    stream_bits_per_sample: u8,
    stream_is_float: bool,
    stream_is_loopback: bool,
    now_playing_slot: Option<Arc<NowPlayingSlot>>,
}

impl AudioAnalyzer {
    pub fn new(sample_rate: u32, writer: TripleBufferWriter<AudioFrameSnapshot>) -> Self {
        let sr_u32 = sample_rate.max(8_000);
        let sr = sr_u32 as f64;
        let mut planner = RealFftPlanner::<f32>::new();
        let fft_fast = planner.plan_fft_forward(FFT_FAST_SIZE);
        let fft_sub = planner.plan_fft_forward(FFT_SUB_SIZE);
        let fast_scratch = fft_fast.make_scratch_vec();
        let sub_scratch = fft_sub.make_scratch_vec();

        let (win_hann_1024, hann_scale, win_bh_8192, bh_scale) =
            build_analysis_windows::<FFT_FAST_SIZE, FFT_SUB_SIZE>();

        let key_templates = build_key_templates();
        let chord_templates = build_chord_templates();

        let f_max = (sr * 0.48).min(20_000.0);
        let bands_64_range = build_log_band_ranges::<64>(sr, f_max);
        let bands_128_range = build_log_band_ranges::<128>(sr, f_max);
        let bands_512_range = build_log_band_ranges::<512>(sr, f_max);

        Self {
            sr,
            sr_u32,
            writer,
            frame_seq: 0,
            dsp_bypass_flag: true,
            hist_l: Box::new([0.0; FFT_SUB_SIZE]),
            hist_r: Box::new([0.0; FFT_SUB_SIZE]),
            hist_pos: 0,
            samples_since_hop: 0,
            fft_fast,
            fft_sub,
            win_hann_1024,
            win_bh_8192,
            fast_in: Box::new([0.0; FFT_FAST_SIZE]),
            sub_in: Box::new([0.0; FFT_SUB_SIZE]),
            fast_spec_l: Box::new([Complex::new(0.0, 0.0); FFT_FAST_BINS]),
            fast_spec_r: Box::new([Complex::new(0.0, 0.0); FFT_FAST_BINS]),
            sub_spec_l: Box::new([Complex::new(0.0, 0.0); FFT_SUB_BINS]),
            sub_spec_r: Box::new([Complex::new(0.0, 0.0); FFT_SUB_BINS]),
            fast_scratch,
            sub_scratch,
            hann_scale,
            bh_scale,
            fused_l: Box::new([0.0; FFT_SUB_BINS]),
            fused_r: Box::new([0.0; FFT_SUB_BINS]),
            fused_mid: Box::new([0.0; FFT_SUB_BINS]),
            fused_side: Box::new([0.0; FFT_SUB_BINS]),
            bands_64_range,
            bands_128_range,
            bands_512_range,
            cqt: Box::new(AlignedCqtBank::new(sr)),
            cqt_raw: [0.0; CQT_BINS],
            cqt_h_ema: [0.0; CQT_BINS],
            key_templates,
            chord_templates,
            prev_mag_fast: Box::new([0.0; FFT_FAST_BINS]),
            onset_ring: Box::new([0.0; ONSET_CAP]),
            onset_idx: 0,
            onset_fill: 0,
            hops_since_ac: 0,
            hop_rate: sr / ANALYSIS_HOP as f64,
            bpm: 120.0,
            beat_phase: 0.0,
            downbeat_pulse: 0.0,
            prev_flux: 0.0,
            fast_transient: 0.0,
            punch_groove: 0.0,
            macro_envelope: 0.0,
            spectral_centroid_hz: 0.0,
            haas_azimuth_rad: 0.0,
            phase_edges_hz: [20.0, 60.0, 160.0, 400.0, 900.0, 2200.0, 5500.0, 11_000.0, 20_000.0],
            phase_ll: [0.0; PHASE_CORR_BANDS],
            phase_rr: [0.0; PHASE_CORR_BANDS],
            phase_lr: [0.0; PHASE_CORR_BANDS],
            loudness_meter: Box::new(LoudnessMasteringMeter::new(sr_u32)),
            silent_samples: 0,
            iec31: Box::new(MultirateIec61260Bank::new(sr_u32)),
            stereo_meter: Box::new(StereoMasteringMeter::new(sr_u32)),
            spectral_reassignment: Box::new(SpectralReassignmentAnalyzer::new(sr_u32)),
            scope_trigger: Box::new(ScopeTriggerEngine::new(sr_u32)),
            stream_sample_rate_hz: sr_u32,
            stream_bits_per_sample: 32,
            stream_is_float: true,
            stream_is_loopback: true,
            now_playing_slot: None,
        }
    }

    pub fn set_dsp_bypass_flag(&mut self, bypass: bool) {
        self.dsp_bypass_flag = bypass;
    }

    pub fn set_stream_format(&mut self, sr_hz: u32, bits: u8, is_float: bool, is_loopback: bool) {
        self.stream_sample_rate_hz = sr_hz.max(8_000);
        self.stream_bits_per_sample = match bits {
            16 | 24 | 32 => bits,
            _ => 32,
        };
        self.stream_is_float = is_float;
        self.stream_is_loopback = is_loopback;
    }

    pub fn set_now_playing_slot(&mut self, slot: Arc<NowPlayingSlot>) {
        self.now_playing_slot = Some(slot);
    }

    pub fn set_sample_rate_hz(&mut self, sample_rate: u32) {
        let sr_u32 = sample_rate.max(8_000);
        if sr_u32 == self.sr_u32 {
            return;
        }
        let sr = sr_u32 as f64;
        self.sr_u32 = sr_u32;
        self.sr = sr;
        self.hop_rate = sr / ANALYSIS_HOP as f64;
        let f_max = (sr * 0.48).min(20_000.0);
        self.bands_64_range = build_log_band_ranges::<64>(sr, f_max);
        self.bands_128_range = build_log_band_ranges::<128>(sr, f_max);
        self.bands_512_range = build_log_band_ranges::<512>(sr, f_max);
        self.iec31.ensure_sample_rate(sr_u32);
        self.stereo_meter.ensure_sample_rate(sr_u32);
        self.spectral_reassignment.ensure_sample_rate(sr_u32);
        self.loudness_meter.ensure_sample_rate(sr_u32);
        self.scope_trigger.ensure_sample_rate(sr_u32);
    }

    /// Immediately zeroes the latest 1024-sample stereo capture window, SVF crossover states,
    /// loudness/true-peak metrology, and reassigned peak-hold state on 35 ms stall watchdog.
    pub fn notify_watchdog_stall(&mut self) {
        let start_1024 = self.hist_pos.wrapping_sub(STEREO_PCM_1024) & HIST_MASK;
        for i in 0..STEREO_PCM_1024 {
            let idx = (start_1024 + i) & HIST_MASK;
            self.hist_l[idx] = 0.0;
            self.hist_r[idx] = 0.0;
        }
        self.stereo_meter.reset_immediate_zero();
        self.spectral_reassignment.reset_immediate_zero();
        self.loudness_meter.reset_immediate_zero();
        self.scope_trigger.reset_immediate_zero();
        self.silent_samples = self.silent_samples.max(4096);
    }

    /// Processes a block of stereo frames with zero heap allocations and publishes fresh
    /// `AudioFrameSnapshot` updates to the wait-free triple buffer.
    pub fn process_stereo_frames(&mut self, frames: &[[f32; 2]]) {
        if frames.is_empty() {
            return;
        }
        let mut published = false;
        for frame in frames {
            let xl = fin0(frame[0]).clamp(-16.0, 16.0);
            let xr = fin0(frame[1]).clamp(-16.0, 16.0);
            if xl.abs().max(xr.abs()) <= 1.0e-6 {
                self.silent_samples = self.silent_samples.saturating_add(1);
            } else {
                self.silent_samples = 0;
            }

            self.hist_l[self.hist_pos] = xl;
            self.hist_r[self.hist_pos] = xr;
            self.hist_pos = (self.hist_pos + 1) & HIST_MASK;

            self.cqt.step_sample(xl as f64, xr as f64);
            self.iec31.step_sample(xl as f64, xr as f64);
            self.stereo_meter.step_sample(xl as f64, xr as f64);
            self.loudness_meter.step_sample(xl as f64, xr as f64);
            self.scope_trigger.step_sample(xl, xr);

            self.samples_since_hop += 1;
            if self.samples_since_hop >= ANALYSIS_HOP {
                self.samples_since_hop = 0;
                self.cqt.flush_denormals();
                self.run_analysis_hop();
                published = true;
            }
        }

        if !published && frames.len() >= 64 {
            self.cqt.flush_denormals();
            self.run_analysis_hop();
        }
    }

    fn run_analysis_hop(&mut self) {
        // 1. Copy windowed 1024-sample Hann buffers (most recent 1024 samples)
        let start_1024 = self.hist_pos.wrapping_sub(FFT_FAST_SIZE) & HIST_MASK;
        for i in 0..FFT_FAST_SIZE {
            let idx = (start_1024 + i) & HIST_MASK;
            self.fast_in[i] = self.hist_l[idx] * self.win_hann_1024[i];
        }
        let _ = self.fft_fast.process_with_scratch(
            &mut *self.fast_in,
            &mut *self.fast_spec_l,
            &mut self.fast_scratch,
        );

        for i in 0..FFT_FAST_SIZE {
            let idx = (start_1024 + i) & HIST_MASK;
            self.fast_in[i] = self.hist_r[idx] * self.win_hann_1024[i];
        }
        let _ = self.fft_fast.process_with_scratch(
            &mut *self.fast_in,
            &mut *self.fast_spec_r,
            &mut self.fast_scratch,
        );

        // 2. Copy windowed 8192-sample Blackman-Harris buffers
        for i in 0..FFT_SUB_SIZE {
            let idx = (self.hist_pos + i) & HIST_MASK;
            self.sub_in[i] = self.hist_l[idx] * self.win_bh_8192[i];
        }
        let _ = self.fft_sub.process_with_scratch(
            &mut *self.sub_in,
            &mut *self.sub_spec_l,
            &mut self.sub_scratch,
        );

        for i in 0..FFT_SUB_SIZE {
            let idx = (self.hist_pos + i) & HIST_MASK;
            self.sub_in[i] = self.hist_r[idx] * self.win_bh_8192[i];
        }
        let _ = self.fft_sub.process_with_scratch(
            &mut *self.sub_in,
            &mut *self.sub_spec_r,
            &mut self.sub_scratch,
        );

        // 3. Fuse 8192-BH (20..120 Hz pure, cosine crossfade 120..360 Hz) with 1024-Hann (>= 360 Hz)
        let df_sub = self.sr / FFT_SUB_SIZE as f64;
        let ratio = FFT_FAST_SIZE as f64 / FFT_SUB_SIZE as f64; // 1/8
        let h_scale = self.hann_scale;
        let b_scale = self.bh_scale;

        for k in 0..FFT_SUB_BINS {
            let f = k as f64 * df_sub;
            let w_sub = if f <= 120.0 {
                1.0
            } else if f >= 360.0 {
                0.0
            } else {
                let u = (f - 120.0) / 240.0;
                0.5 * (1.0 + (PI * u).cos())
            };
            let w_fast = 1.0 - w_sub;

            let sl = self.sub_spec_l[k];
            let sr = self.sub_spec_r[k];
            let sub_ml = ((sl.re as f64).hypot(sl.im as f64)) * b_scale;
            let sub_mr = ((sr.re as f64).hypot(sr.im as f64)) * b_scale;
            let sub_mm = (0.5 * (sl.re + sr.re) as f64).hypot(0.5 * (sl.im + sr.im) as f64) * b_scale;
            let sub_ms = (0.5 * (sl.re - sr.re) as f64).hypot(0.5 * (sl.im - sr.im) as f64) * b_scale;

            let f_pos = (k as f64 * ratio).min((FFT_FAST_BINS - 1) as f64);
            let i0 = f_pos.floor() as usize;
            let i1 = (i0 + 1).min(FFT_FAST_BINS - 1);
            let frac = (f_pos - i0 as f64) as f32;
            let fl0 = self.fast_spec_l[i0];
            let fl1 = self.fast_spec_l[i1];
            let fr0 = self.fast_spec_r[i0];
            let fr1 = self.fast_spec_r[i1];

            let fl_re = fl0.re + (fl1.re - fl0.re) * frac;
            let fl_im = fl0.im + (fl1.im - fl0.im) * frac;
            let fr_re = fr0.re + (fr1.re - fr0.re) * frac;
            let fr_im = fr0.im + (fr1.im - fr0.im) * frac;

            let fast_ml = (fl_re as f64).hypot(fl_im as f64) * h_scale;
            let fast_mr = (fr_re as f64).hypot(fr_im as f64) * h_scale;
            let fast_mm = (0.5 * (fl_re + fr_re) as f64).hypot(0.5 * (fl_im + fr_im) as f64) * h_scale;
            let fast_ms = (0.5 * (fl_re - fr_re) as f64).hypot(0.5 * (fl_im - fr_im) as f64) * h_scale;

            self.fused_l[k] = fin0((w_sub * sub_ml + w_fast * fast_ml) as f32);
            self.fused_r[k] = fin0((w_sub * sub_mr + w_fast * fast_mr) as f32);
            self.fused_mid[k] = fin0((w_sub * sub_mm + w_fast * fast_mm) as f32);
            self.fused_side[k] = fin0((w_sub * sub_ms + w_fast * fast_ms) as f32);
        }

        // 4. Spectral flux, spectral centroid, and 8-band stereo phase correlation from 1024-FFT
        let df_fast = self.sr / FFT_FAST_SIZE as f64;
        let mut flux_all = 0.0_f64;
        let mut flux_low = 0.0_f64;
        let mut cent_num = 0.0_f64;
        let mut cent_den = 0.0_f64;
        let mut band_ll = [0.0_f64; PHASE_CORR_BANDS];
        let mut band_rr = [0.0_f64; PHASE_CORR_BANDS];
        let mut band_lr = [0.0_f64; PHASE_CORR_BANDS];

        for k in 1..FFT_FAST_BINS {
            let f = k as f64 * df_fast;
            let xl = self.fast_spec_l[k];
            let xr = self.fast_spec_r[k];
            let ml = (xl.re as f64).hypot(xl.im as f64) * h_scale;
            let mr = (xr.re as f64).hypot(xr.im as f64) * h_scale;
            let m_avg = 0.5 * (ml + mr);
            let prev = self.prev_mag_fast[k] as f64;
            let diff = (m_avg - prev).max(0.0);
            flux_all += diff;
            if f <= 160.0 {
                flux_low += diff * 2.5;
            }
            self.prev_mag_fast[k] = fin0(m_avg as f32);
            cent_num += f * m_avg;
            cent_den += m_avg;

            for b in 0..PHASE_CORR_BANDS {
                if f >= self.phase_edges_hz[b] && f < self.phase_edges_hz[b + 1] {
                    band_ll[b] += xl.re as f64 * xl.re as f64 + xl.im as f64 * xl.im as f64;
                    band_rr[b] += xr.re as f64 * xr.re as f64 + xr.im as f64 * xr.im as f64;
                    band_lr[b] += xl.re as f64 * xr.re as f64 + xl.im as f64 * xr.im as f64;
                    break;
                }
            }
        }

        self.spectral_centroid_hz = if cent_den > 1.0e-7 {
            fin0((cent_num / cent_den) as f32).clamp(0.0, 24_000.0)
        } else {
            0.0
        };

        let pc_alpha = 0.35;
        let mut phase_corr_8 = [0.0_f32; PHASE_CORR_BANDS];
        for b in 0..PHASE_CORR_BANDS {
            self.phase_ll[b] = flush_denorm_f64(self.phase_ll[b] + pc_alpha * (band_ll[b] - self.phase_ll[b]));
            self.phase_rr[b] = flush_denorm_f64(self.phase_rr[b] + pc_alpha * (band_rr[b] - self.phase_rr[b]));
            self.phase_lr[b] = flush_denorm_f64(self.phase_lr[b] + pc_alpha * (band_lr[b] - self.phase_lr[b]));
            let denom = (self.phase_ll[b] * self.phase_rr[b]).sqrt();
            phase_corr_8[b] = if denom > 1.0e-12 {
                fin0((self.phase_lr[b] / denom) as f32).clamp(-1.0, 1.0)
            } else {
                0.0
            };
        }

        // 5. Read 84-bin CQT + HPSS (horizontal sustain EMA vs vertical 5-bin semitone median)
        let mut az_num = [0.0_f64; AZIMUTH_BANDS];
        let mut az_den = [0.0_f64; AZIMUTH_BANDS];
        let mut side_p = [0.0_f64; AZIMUTH_BANDS];
        let mut mid_p = [0.0_f64; AZIMUTH_BANDS];
        let mut total_el = 0.0_f64;
        let mut total_er = 0.0_f64;

        for k in 0..CQT_BINS {
            let l_re = self.cqt.s3_re_l[k];
            let l_im = self.cqt.s3_im_l[k];
            let r_re = self.cqt.s3_re_r[k];
            let r_im = self.cqt.s3_im_r[k];
            let mag_l = 2.0 * l_re.hypot(l_im);
            let mag_r = 2.0 * r_re.hypot(r_im);
            let mag = (0.5 * (mag_l + mag_r)).min(4.0);
            self.cqt_raw[k] = fin0(mag as f32).clamp(0.0, 1.0);
            self.cqt_h_ema[k] += 0.14 * (self.cqt_raw[k] - self.cqt_h_ema[k]);

            total_el += mag_l * mag_l;
            total_er += mag_r * mag_r;
            let m_re = 0.5 * (l_re + r_re);
            let m_im = 0.5 * (l_im + r_im);
            let s_re = 0.5 * (l_re - r_re);
            let s_im = 0.5 * (l_im - r_im);
            let ab = (k * AZIMUTH_BANDS) / CQT_BINS;
            az_num[ab] += mag_r * mag_r - mag_l * mag_l;
            az_den[ab] += mag_r * mag_r + mag_l * mag_l;
            mid_p[ab] += m_re * m_re + m_im * m_im;
            side_p[ab] += s_re * s_re + s_im * s_im;
        }

        let (cqt_harm, cqt_perc, h_energy, p_energy, azimuth_16, side_ratio_16) =
            compute_cqt_hpss_and_azimuth(&self.cqt_raw, &self.cqt_h_ema, &az_num, &az_den, &mid_p, &side_p);
        let pan_az = if total_el + total_er > 1.0e-12 {
            ((total_er - total_el) / (total_er + total_el)).clamp(-1.0, 1.0) * std::f64::consts::FRAC_PI_2
        } else {
            0.0
        };
        let itd_az = estimate_haas_itd_rad(&self.hist_l, &self.hist_r, self.hist_pos, self.sr);
        let target_az = (0.65 * pan_az + 0.35 * itd_az)
            .clamp(-std::f64::consts::FRAC_PI_2, std::f64::consts::FRAC_PI_2);
        self.haas_azimuth_rad += 0.25 * (target_az - self.haas_azimuth_rad);

        self.iec31.commit_hpss_frame();
        let silence_sec = self.silent_samples as f64 / self.sr;
        let dt = ANALYSIS_HOP as f64 / self.sr;
        if silence_sec > 0.080 {
            let damp = (-dt / 0.040).exp();
            self.cqt.scale_and_flush(damp);
            self.iec31.apply_silence_damp(damp);
            self.stereo_meter.apply_silence_damp(damp);
            self.loudness_meter.apply_silence_damp(damp);
            for v in &mut self.cqt_h_ema {
                *v *= damp as f32;
                if *v < 1.0e-7 { *v = 0.0; }
            }
            for b in 0..PHASE_CORR_BANDS {
                self.phase_ll[b] *= damp * damp;
                self.phase_rr[b] *= damp * damp;
                self.phase_lr[b] *= damp * damp;
                if self.phase_ll[b] < 1.0e-14 { self.phase_ll[b] = 0.0; }
                if self.phase_rr[b] < 1.0e-14 { self.phase_rr[b] = 0.0; }
                if self.phase_lr[b].abs() < 1.0e-14 { self.phase_lr[b] = 0.0; }
            }
            self.haas_azimuth_rad *= damp;
            if self.haas_azimuth_rad.abs() < 1.0e-7 { self.haas_azimuth_rad = 0.0; }
        }

        // 6. Octave-folded 12-tone Chroma + Key/Chord detection
        let mut chroma_12 = [0.0_f32; CHROMA_BINS];
        let mut chroma_max = 0.0_f32;
        for k in 0..CQT_BINS {
            let pc = k % CHROMA_BINS;
            chroma_12[pc] += self.cqt_raw[k];
            if chroma_12[pc] > chroma_max { chroma_max = chroma_12[pc]; }
        }
        let chroma_norm_gate = ((chroma_max - 0.002) / 0.018).clamp(0.0, 1.0);
        if chroma_max > 1.0e-6 {
            let inv = chroma_norm_gate / chroma_max;
            for c in &mut chroma_12 { *c = (*c * inv).clamp(0.0, 1.0); }
        }
        let (key_root, key_minor, key_conf) = detect_key(&chroma_12, &self.key_templates);
        let (chord_root, chord_qual, chord_conf) = detect_chord(&chroma_12, &self.chord_templates);

        // 7. Tempo / Beat-Phase PLL tracker
        let combined_flux = (0.045 * (flux_all + flux_low)).clamp(0.0, 1.0);
        self.onset_ring[self.onset_idx] = combined_flux as f32;
        self.onset_idx = (self.onset_idx + 1) % ONSET_CAP;
        if self.onset_fill < ONSET_CAP { self.onset_fill += 1; }
        self.hops_since_ac += 1;
        if self.hops_since_ac >= 16 {
            self.hops_since_ac = 0;
            if let Some(est_bpm) = estimate_tempo_bpm(
                &*self.onset_ring,
                self.onset_idx,
                self.onset_fill,
                self.hop_rate,
            ) {
                self.bpm += 0.25 * (est_bpm - self.bpm);
            }
        }
        if silence_sec <= 0.050 && (combined_flux > 0.005 || self.macro_envelope > 0.020) {
            self.beat_phase += (self.bpm / 60.0) * dt;
            if combined_flux > 0.25 && combined_flux > self.prev_flux * 1.15 {
                let err = if self.beat_phase > 0.5 { 1.0 - self.beat_phase } else { -self.beat_phase };
                self.beat_phase += err * 0.14;
                if self.beat_phase < 0.0 { self.beat_phase += 1.0; }
            }
            if self.beat_phase >= 1.0 {
                self.beat_phase = self.beat_phase.rem_euclid(1.0);
                self.downbeat_pulse = 1.0;
            } else {
                self.downbeat_pulse *= (-dt / 0.090).exp();
            }
        } else {
            self.downbeat_pulse *= (-dt / 0.040).exp();
            if self.downbeat_pulse < 1.0e-7 { self.downbeat_pulse = 0.0; }
        }
        self.prev_flux = combined_flux;

        // 8. Ballistics envelopes
        if silence_sec > 0.080 {
            let damp = (-dt / 0.040).exp();
            self.fast_transient *= damp;
            self.punch_groove *= damp;
            self.macro_envelope *= damp;
            self.downbeat_pulse *= damp;
            self.beat_phase *= damp;
            if self.beat_phase < 1.0e-5 { self.beat_phase = 0.0; }
            if self.fast_transient < 1.0e-7 { self.fast_transient = 0.0; }
            if self.punch_groove < 1.0e-7 { self.punch_groove = 0.0; }
            if self.macro_envelope < 1.0e-7 { self.macro_envelope = 0.0; }
            if self.downbeat_pulse < 1.0e-7 { self.downbeat_pulse = 0.0; }
        } else {
            let fc = if combined_flux > self.fast_transient { 1.0 - (-dt / 0.002).exp() } else { 1.0 - (-dt / 0.055).exp() };
            self.fast_transient += fc * (combined_flux - self.fast_transient);
            let punch_tgt = (0.55 * combined_flux + 0.45 * p_energy as f64).clamp(0.0, 1.0);
            let pc = if punch_tgt > self.punch_groove { 1.0 - (-dt / 0.008).exp() } else { 1.0 - (-dt / 0.160).exp() };
            self.punch_groove += pc * (punch_tgt - self.punch_groove);
            let mc = if h_energy as f64 > self.macro_envelope { 1.0 - (-dt / 0.120).exp() } else { 1.0 - (-dt / 0.450).exp() };
            self.macro_envelope += mc * (h_energy as f64 - self.macro_envelope);
        }

        // 9. Update BS.1770-4 loudness/true-peak metrology & multi-resolution reassigned spectrogram
        let lm = self.loudness_meter.commit_hop(self.silent_samples, ANALYSIS_HOP);
        let rs = self.spectral_reassignment.compute_hop(
            &self.hist_l,
            &self.hist_r,
            self.hist_pos,
            self.silent_samples,
            ANALYSIS_HOP,
        );

        // 10. Write snapshot into lock-free triple buffer and publish
        self.frame_seq = self.frame_seq.wrapping_add(1);
        let seq = self.frame_seq;
        let sr_u32 = self.sr_u32;
        let dsp_bypass = self.dsp_bypass_flag;
        let start_wave = self.hist_pos.wrapping_sub(512) & HIST_MASK;
        let snap = self.writer.write_slot();
        snap.frame_seq = seq;
        snap.sample_rate = sr_u32;
        snap.dsp_bypass = dsp_bypass;

        map_log_bands(&self.fused_l, &self.bands_64_range, &mut snap.bands_64_l);
        map_log_bands(&self.fused_r, &self.bands_64_range, &mut snap.bands_64_r);
        map_log_bands(&self.fused_mid, &self.bands_64_range, &mut snap.bands_64_mid);
        map_log_bands(&self.fused_side, &self.bands_64_range, &mut snap.bands_64_side);

        map_log_bands(&self.fused_l, &self.bands_128_range, &mut snap.bands_128_l);
        map_log_bands(&self.fused_r, &self.bands_128_range, &mut snap.bands_128_r);
        map_log_bands(&self.fused_mid, &self.bands_128_range, &mut snap.bands_128_mid);
        map_log_bands(&self.fused_side, &self.bands_128_range, &mut snap.bands_128_side);

        map_log_bands(&self.fused_l, &self.bands_512_range, &mut snap.bands_512_l);
        map_log_bands(&self.fused_r, &self.bands_512_range, &mut snap.bands_512_r);
        map_log_bands(&self.fused_mid, &self.bands_512_range, &mut snap.bands_512_mid);
        map_log_bands(&self.fused_side, &self.bands_512_range, &mut snap.bands_512_side);

        for i in 0..512 {
            let idx = (start_wave + i) & HIST_MASK;
            let l = self.hist_l[idx];
            let r = self.hist_r[idx];
            snap.waveform_512_l[i] = l;
            snap.waveform_512_r[i] = r;
            snap.pcm_lr[i] = [l, r];
        }
        let start_1024 = self.hist_pos.wrapping_sub(STEREO_PCM_1024) & HIST_MASK;
        for i in 0..STEREO_PCM_1024 {
            let idx = (start_1024 + i) & HIST_MASK;
            snap.stereo_pcm_1024[i] = [self.hist_l[idx], self.hist_r[idx]];
        }
        let sm = self.stereo_meter.compute_hop_metrics(&snap.stereo_pcm_1024, self.silent_samples);
        snap.phase_corr_4 = sm.phase_corr_4;
        snap.rms_l = sm.rms_l;
        snap.rms_r = sm.rms_r;
        snap.rms_mid = sm.rms_mid;
        snap.rms_side = sm.rms_side;
        snap.peak_l = sm.peak_l;
        snap.peak_r = sm.peak_r;
        snap.peak_mid = sm.peak_mid;
        snap.peak_side = sm.peak_side;
        snap.azimuth_64 = sm.azimuth_64;

        snap.trigger_offset = compute_rising_trigger_offset(&snap.pcm_lr);

        snap.cqt_84 = self.cqt_raw;
        snap.cqt_harmonic_84 = cqt_harm;
        snap.cqt_percussive_84 = cqt_perc;
        snap.chroma_12 = chroma_12;
        snap.dominant_key_root = key_root;
        snap.dominant_key_minor = key_minor;
        snap.key_confidence = key_conf;
        snap.dominant_chord_root = chord_root;
        snap.dominant_chord_quality = chord_qual;
        snap.chord_confidence = chord_conf;
        snap.bpm = self.bpm as f32;
        snap.beat_phase = self.beat_phase as f32;
        snap.downbeat_pulse = self.downbeat_pulse as f32;
        snap.fast_transient = self.fast_transient as f32;
        snap.punch_groove = self.punch_groove as f32;
        snap.macro_envelope = self.macro_envelope as f32;
        snap.harmonic_energy = h_energy;
        snap.percussive_energy = p_energy;
        snap.spectral_centroid_hz = self.spectral_centroid_hz;
        snap.haas_azimuth_rad = self.haas_azimuth_rad as f32;
        snap.azimuth_16 = azimuth_16;
        snap.side_ratio_16 = side_ratio_16;
        snap.phase_corr_8 = phase_corr_8;
        lm.write_to_snapshot(snap);
        snap.iso31_l = self.iec31.iso31_l;
        snap.iso31_r = self.iec31.iso31_r;
        snap.iso31_mid = self.iec31.iso31_mid;
        snap.harmonic_energy_31 = self.iec31.harmonic_energy_31;
        snap.percussive_energy_31 = self.iec31.percussive_energy_31;
        snap.transient_punch = self.iec31.transient_punch;

        snap.spec_reassigned_dbfs = rs.spec_reassigned_dbfs;
        snap.spec_raw_dbfs = rs.spec_raw_dbfs;
        snap.spec_ms_balance = rs.spec_ms_balance;
        snap.spec_peak_hold_dbfs = rs.spec_peak_hold_dbfs;
        snap.reassigned_centroid_hz = rs.reassigned_centroid_hz;
        snap.spectral_crest_db = rs.spectral_crest_db;
        snap.reassigned_peak_hz = rs.reassigned_peak_hz;
        snap.reassigned_ms_width = rs.reassigned_ms_width;
        self.scope_trigger.commit_hop_into(self.silent_samples, snap);

        snap.stream_sample_rate_hz = self.stream_sample_rate_hz;
        snap.stream_bits_per_sample = self.stream_bits_per_sample;
        snap.stream_is_float = self.stream_is_float;
        snap.stream_is_loopback = self.stream_is_loopback;
        if let Some(slot) = self.now_playing_slot.as_ref() {
            let (bytes, len) = slot.read();
            snap.set_now_playing_bytes(bytes, len);
        }

        snap.sanitize_in_place();
        self.writer.publish();
    }
}
