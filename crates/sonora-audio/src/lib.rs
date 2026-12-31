pub mod analyzer;
pub mod analyzer_helpers;
pub mod analyzer_meters;
pub mod capture;
pub mod dsp_chain;
pub mod io;
pub mod loudness_metrology;
pub mod multirate_iec61260;
pub mod reverb;
pub mod scope_trigger;
pub mod spectral_reassignment;
pub mod stereo_metrology;
pub mod wav_ir;

pub use analyzer::{cqt_bin_freq_hz, freq_to_cqt_bin, AudioAnalyzer, FFT_FAST_SIZE, FFT_SUB_SIZE};
pub use capture::{
    convert_interleaved_chunk_to_stereo, enumerate_capture_sources, AudioCaptureSource,
    AudioWorkerCore, CaptureTelemetry, SampleToF32, StereoDecimator, TestSignalGenerator,
    WASAPI_IDLE_WATCHDOG_NS,
};
pub use dsp_chain::{
    AtomicDspControl, DspChain, DspCommandHandle, EqBandCommand,
};
pub use io::{
    is_virtual_loopback_endpoint, select_safe_physical_output, validate_output_sink_interlock,
    AudioEndpointInfo, AudioIoError, EndpointDirection, FeedbackInterlockError,
    PathologicalRegime, ReferenceMasteringSynthesizer, SonoraAudioRuntime, SpscStereoRingBuffer,
    SynthSignalMode,
};
pub use loudness_metrology::{LoudnessMasteringMeter, LoudnessMetrologyFrame, BS1770_HIST_BINS};
pub use multirate_iec61260::MultirateIec61260Bank;
pub use reverb::{
    synthesize_sony_es_true_stereo_ir, AcousticReverbKernel, EarlyReflectionNetwork,
    PartitionedIrBank, UniformPartitionedConvolver,
};
pub use scope_trigger::{ScopeTriggerEngine, SCOPE_RING_CAP};
pub use spectral_reassignment::{ReassignedSpectralFrame, SpectralReassignmentAnalyzer};
pub use stereo_metrology::{StereoMasteringMeter, StereoMetrologyFrame};
pub use wav_ir::{TrueStereoIr, WavIrError, WavIrLoader};

#[cfg(test)]
mod tests {
    use super::*;
    use sonora_core::{
        triple_buffer, AudioFrameSnapshot, BiquadFilterType, EqChannel, SoundfieldVenue,
    };

    fn make_capture(id: &str, name: &str, dir: EndpointDirection) -> AudioEndpointInfo {
        AudioEndpointInfo {
            id: id.into(),
            name: name.into(),
            direction: dir,
            is_default: false,
        }
    }

    #[test]
    fn feedback_interlock_blocks_virtual_and_matching_endpoints() {
        let cable_out = make_capture(
            "wasapi:cap-cable",
            "CABLE Output (VB-Audio Virtual Cable)",
            EndpointDirection::Capture,
        );
        let cable_in = make_capture(
            "wasapi:ren-cable",
            "CABLE Input (VB-Audio Virtual Cable)",
            EndpointDirection::PhysicalRender,
        );
        let vb_generic = make_capture(
            "wasapi:vb",
            "Speakers (VB-Audio)",
            EndpointDirection::PhysicalRender,
        );
        let virtual_cable = make_capture(
            "wasapi:vc",
            "Virtual Cable Audio",
            EndpointDirection::PhysicalRender,
        );
        let realtek = make_capture(
            "wasapi:realtek-dac-01",
            "Speakers (Realtek(R) Audio)",
            EndpointDirection::PhysicalRender,
        );
        let default_loop = make_capture(
            "wasapi:realtek-dac-01",
            "Speakers (Realtek(R) Audio)",
            EndpointDirection::LoopbackRender,
        );
        let empty_default = make_capture("", "", EndpointDirection::PhysicalRender);

        assert!(validate_output_sink_interlock(&cable_out, &cable_in).is_err());
        assert!(validate_output_sink_interlock(&cable_out, &vb_generic).is_err());
        assert!(validate_output_sink_interlock(&cable_out, &virtual_cable).is_err());
        assert!(validate_output_sink_interlock(&cable_out, &empty_default).is_err());
        assert!(validate_output_sink_interlock(&default_loop, &realtek).is_err());
        assert!(validate_output_sink_interlock(&cable_out, &realtek).is_ok());

        let candidates = [cable_in, vb_generic, realtek.clone()];
        let picked = select_safe_physical_output(&cable_out, &candidates, None).unwrap();
        assert_eq!(picked.id, realtek.id);
    }

    #[test]
    fn cold_boot_dsp_is_bit_transparent_dry() {
        let mut dsp = DspChain::new(48_000);
        assert!(dsp.is_bypassed());
        let mut buf = [[0.25_f32, -0.5_f32]; 128];
        let orig = buf;
        dsp.process_stereo_in_place(&mut buf);
        assert_eq!(buf, orig);
    }

    #[test]
    fn shift_b_panic_bypass_ramps_and_zeroes_wet_within_5ms() {
        let mut dsp = DspChain::new(48_000);
        let cmd = dsp.command_handle();
        dsp.configure_venue_immediate(SoundfieldVenue::Church.default_params());
        cmd.set_reverb_wet(0.65);
        cmd.set_dbfb(true, 9.0);
        cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
            band: 1,
            gain_db: 12.0,
        });

        let mut warm = [[0.0_f32; 2]; 48_000];
        for (i, f) in warm.iter_mut().enumerate() {
            let s = (2.0 * std::f32::consts::PI * 100.0 * i as f32 / 48_000.0).sin() * 0.25;
            *f = [s, s];
        }
        dsp.process_stereo_in_place(&mut warm);

        // Trigger Shift+B panic bypass and feed silence so any residual wet tail would show up immediately.
        dsp.trigger_panic_bypass();
        let ramp_len = dsp.panic_ramp_samples();
        assert_eq!(ramp_len, 240);

        let mut tail = [[0.0_f32; 2]; 1024];
        dsp.process_stereo_in_place(&mut tail);

        // Wet tail decays cleanly during 5ms cosine ramp and must be exact 0.0 at/after sample 240.
        assert!(!dsp.is_panic_ramp_active());
        assert!(dsp.is_bypassed());
        for (i, f) in tail[ramp_len..].iter().enumerate() {
            assert_eq!(
                *f,
                [0.0, 0.0],
                "non-zero residual wet tail at sample {} after 5ms panic bypass",
                ramp_len + i
            );
        }
    }

    #[test]
    fn dbfb_scales_inversely_with_program_level() {
        let mut quiet = DspChain::new(48_000);
        let cq = quiet.command_handle();
        cq.set_dbfb(true, 8.0);
        let mut quiet_buf = [[0.01_f32, 0.01_f32]; 24_000];
        quiet.process_stereo_in_place(&mut quiet_buf);

        let mut loud = DspChain::new(48_000);
        let cl = loud.command_handle();
        cl.set_dbfb(true, 8.0);
        let mut loud_buf = [[0.85_f32, 0.85_f32]; 24_000];
        loud.process_stereo_in_place(&mut loud_buf);

        assert!(
            quiet.current_dbfb_applied_db() > loud.current_dbfb_applied_db() + 3.0,
            "expected DBFB boost on quiet ({:.2} dB) >> loud ({:.2} dB)",
            quiet.current_dbfb_applied_db(),
            loud.current_dbfb_applied_db()
        );
    }

    #[test]
    fn mid_side_eq_and_4ch_wav_ir_roundtrip() {
        // 4-channel True-Stereo WAV IR encoded in-memory with hound (IEEE Float 32-bit).
        let mut wav_bytes = Vec::new();
        {
            let spec = hound::WavSpec {
                channels: 4,
                sample_rate: 48_000,
                bits_per_sample: 32,
                sample_format: hound::SampleFormat::Float,
            };
            let mut writer = hound::WavWriter::new(std::io::Cursor::new(&mut wav_bytes), spec).unwrap();
            for i in 0..1024 {
                let env = (-(i as f32) / 180.0).exp();
                writer.write_sample(if i == 0 { 1.0 } else { 0.1 * env }).unwrap(); // LL
                writer.write_sample(0.05 * env).unwrap(); // LR
                writer.write_sample(-0.05 * env).unwrap(); // RL
                writer.write_sample(if i == 0 { 1.0 } else { 0.1 * env }).unwrap(); // RR
            }
            writer.finalize().unwrap();
        }
        let ir = WavIrLoader::load_from_bytes(&wav_bytes, 48_000).unwrap();
        assert_eq!(ir.len(), 1024);

        let mut dsp = DspChain::new(48_000);
        dsp.load_custom_ir(&ir);
        let cmd = dsp.command_handle();
        cmd.set_reverb_wet(0.5);
        cmd.apply_eq_command(EqBandCommand::SetMidSideMode(true));
        cmd.apply_eq_command(EqBandCommand::SetParametricBand {
            channel: EqChannel::LeftOrMid,
            band: 2,
            freq_hz: 1000.0,
            gain_db: 6.0,
            q: 1.0,
            filter_type: BiquadFilterType::Peaking,
        });
        assert!(dsp.active_ir_partitions() > 0);

        let mut buf = [[0.0_f32; 2]; 2048];
        buf[0] = [0.8, 0.8];
        dsp.process_stereo_in_place(&mut buf);
        assert!(buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()));
        assert!(buf[512][0].abs() > 1.0e-5, "expected convolved reverb tail");
    }

    #[test]
    fn cqt_locks_a4_440_and_1khz_and_phase_corr_and_loudness() {
        for (freq_hz, expected_bin, min_ratio) in [(440.0_f32, 45usize, 1.8_f32), (1000.0_f32, 59usize, 1.5_f32)] {
            let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
            let mut an = AudioAnalyzer::new(48_000, tx);
            let mut synth = ReferenceMasteringSynthesizer::new(
                48_000,
                SynthSignalMode::CalibrationSine {
                    freq_hz,
                    gain_linear: 0.25,
                },
            );
            let mut buf = [[0.0_f32; 2]; 24_000];
            synth.fill_stereo(&mut buf);
            an.process_stereo_frames(&buf);
            let snap = rx.read();
            assert!(snap.all_floats_finite());

            let (peak_bin, peak_val) = snap
                .cqt_84
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(b.1))
                .unwrap();
            assert_eq!(peak_bin, expected_bin, "freq {freq_hz} Hz locked bin {peak_bin}");
            let max_nbr = snap.cqt_84[peak_bin - 1].max(snap.cqt_84[peak_bin + 1]);
            assert!(
                peak_val / max_nbr.max(1.0e-6) > min_ratio,
                "freq {freq_hz} Hz selectivity ratio too low: {peak_val} vs {max_nbr}"
            );
            if (freq_hz - 1000.0).abs() < 1.0 {
                assert!(
                    (snap.spectral_centroid_hz - 1000.0).abs() < 30.0,
                    "centroid {} Hz != 1000 Hz",
                    snap.spectral_centroid_hz
                );
                assert!(snap.phase_corr_8[4] > 0.98, "in-phase corr = {}", snap.phase_corr_8[4]);
            }
        }

        // Out-of-phase check
        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut an = AudioAnalyzer::new(48_000, tx);
        let mut buf = [[0.0_f32; 2]; 8192];
        for (i, f) in buf.iter_mut().enumerate() {
            let s = (2.0 * std::f32::consts::PI * 1000.0 * i as f32 / 48_000.0).sin() * 0.25;
            *f = [s, -s];
        }
        an.process_stereo_frames(&buf);
        let snap = rx.read();
        assert!(snap.phase_corr_8[4] < -0.98, "out-of-phase corr = {}", snap.phase_corr_8[4]);
    }

    #[test]
    fn multi_format_and_multi_channel_conversion_handles_windows_wasapi_configs() {
        let mut out = [[0.0_f32; 2]; 4];

        // 1ch mono i16 -> duplicate L/R
        let mono_i16: [i16; 2] = [16_384, -16_384];
        let n = convert_interleaved_chunk_to_stereo(&mono_i16, 1, 1.0, &mut out);
        assert_eq!(n, 2);
        assert!((out[0][0] - 0.5).abs() < 1.0e-4 && (out[0][1] - 0.5).abs() < 1.0e-4);
        assert!((out[1][0] + 0.5).abs() < 1.0e-4 && (out[1][1] + 0.5).abs() < 1.0e-4);

        // 6ch 5.1 surround i32 -> extracts Front Left ch[0] & Front Right ch[1]
        let sur_i32: [i32; 6] = [1_073_741_824, -1_073_741_824, 999, 888, 777, 666];
        let n = convert_interleaved_chunk_to_stereo(&sur_i32, 6, 1.0, &mut out);
        assert_eq!(n, 1);
        assert!((out[0][0] - 0.5).abs() < 1.0e-4 && (out[0][1] + 0.5).abs() < 1.0e-4);

        // 8ch 7.1 surround f32 with NaN/Inf sanitization
        let sur_f32: [f32; 8] = [f32::NAN, 0.25, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
        let n = convert_interleaved_chunk_to_stereo(&sur_f32, 8, 2.0, &mut out);
        assert_eq!(n, 1);
        assert_eq!(out[0], [0.0, 0.5]);

        // u16 / i8 / u8 / f64 normalization checks
        let u16_s: [u16; 2] = [32_768, 49_152];
        assert_eq!(convert_interleaved_chunk_to_stereo(&u16_s, 2, 1.0, &mut out), 1);
        assert!(out[0][0].abs() < 1.0e-4 && (out[0][1] - 0.5).abs() < 1.0e-4);

        let dec96 = StereoDecimator::new(96_000);
        assert_eq!(dec96.factor(), 2);
        assert_eq!(StereoDecimator::output_sample_rate(96_000), 48_000);
        let dec192 = StereoDecimator::new(192_000);
        assert_eq!(dec192.factor(), 4);
        assert_eq!(StereoDecimator::output_sample_rate(192_000), 48_000);
        let dec44 = StereoDecimator::new(44_100);
        assert_eq!(dec44.factor(), 1);
        assert_eq!(StereoDecimator::output_sample_rate(44_100), 44_100);
    }

    #[test]
    fn wasapi_callback_stall_watchdog_decays_all_bands_below_1e_4_within_750ms() {
        use std::sync::atomic::{AtomicU64, Ordering};
        use std::sync::Arc;
        use sonora_core::TestSignalMode;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let ring = Arc::new(SpscStereoRingBuffer::with_capacity_pow2(16_384));
        let last_cb_ns = Arc::new(AtomicU64::new(1_000));
        let (mut core, _cmd) = AudioWorkerCore::new(48_000, Arc::clone(&ring), Arc::clone(&last_cb_ns), tx);

        // Excite with 20 frames of MusicPulse at 60 Hz (800 samples/frame).
        let mut gen = TestSignalGenerator::new(48_000, TestSignalMode::MusicPulse);
        let mut frame_buf = [[0.0_f32; 2]; 800];
        let mut now_ns: u64 = 1_000;
        let dt = 1.0_f32 / 60.0;
        let dt_ns = 16_666_667_u64;
        for _ in 0..20 {
            gen.fill_stereo(&mut frame_buf);
            ring.push_frames(&frame_buf);
            now_ns += dt_ns;
            last_cb_ns.store(now_ns, Ordering::Release);
            core.tick_worker(now_ns, dt, TestSignalMode::Off, 0.0);
        }
        let active = rx.read().clone();
        let active_peak = active
            .bands_128_mid
            .iter()
            .copied()
            .fold(0.0_f32, f32::max);
        assert!(active_peak > 0.05, "expected active MusicPulse signal, got {active_peak}");
        assert!(!core.is_callback_stalled());

        // Simulate Windows WASAPI loopback callback stall: ZERO callbacks pushed for > 35 ms + 0.75s (45 frames).
        for _ in 0..45 {
            now_ns += dt_ns;
            core.tick_worker(now_ns, dt, TestSignalMode::Off, 0.0);
        }
        assert!(core.is_callback_stalled(), "watchdog must trip after >35ms idle");

        let decayed = rx.read().clone();
        let max_band = decayed
            .bands_128_l
            .iter()
            .chain(decayed.bands_128_r.iter())
            .chain(decayed.bands_128_mid.iter())
            .chain(decayed.bands_64_mid.iter())
            .chain(decayed.cqt_84.iter())
            .chain(decayed.chroma_12.iter())
            .copied()
            .fold(0.0_f32, f32::max);
        assert!(
            max_band < 1.0e-4,
            "expected all bands < 1e-4 after 0.75s silence stall, got {max_band}"
        );
        assert!(decayed.fast_transient < 1.0e-4, "fast_transient={}", decayed.fast_transient);
        assert!(decayed.punch_groove < 1.0e-4, "punch_groove={}", decayed.punch_groove);
        assert!(decayed.macro_envelope < 1.0e-4, "macro_envelope={}", decayed.macro_envelope);
        assert!(decayed.downbeat_pulse < 1.0e-4, "downbeat_pulse={}", decayed.downbeat_pulse);
    }

    #[test]
    fn test_signal_generator_modes_produce_expected_energy() {
        use sonora_core::TestSignalMode;

        for mode in TestSignalMode::ALL {
            let mut gen = TestSignalGenerator::new(48_000, mode);
            let mut buf = [[0.0_f32; 2]; 2048];
            gen.fill_stereo(&mut buf);
            assert!(buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()));
            let peak = buf
                .iter()
                .map(|f| f[0].abs().max(f[1].abs()))
                .fold(0.0_f32, f32::max);
            if mode == TestSignalMode::Off {
                assert_eq!(peak, 0.0, "Off must produce exact digital silence");
            } else {
                assert!(peak > 0.02, "{mode:?} produced unexpectedly quiet signal: {peak}");
            }
        }
    }
}
