pub mod analyzer;
pub mod dsp_chain;
pub mod io;
pub mod reverb;
pub mod wav_ir;

pub use analyzer::{cqt_bin_freq_hz, freq_to_cqt_bin, AudioAnalyzer, FFT_FAST_SIZE, FFT_SUB_SIZE};
pub use dsp_chain::{
    AtomicDspControl, DspChain, DspCommandHandle, EqBandCommand,
};
pub use io::{
    is_virtual_loopback_endpoint, select_safe_physical_output, validate_output_sink_interlock,
    AudioEndpointInfo, AudioIoError, EndpointDirection, FeedbackInterlockError,
    PathologicalRegime, ReferenceMasteringSynthesizer, SonoraAudioRuntime, SpscStereoRingBuffer,
    SynthSignalMode,
};
pub use reverb::{
    synthesize_sony_es_true_stereo_ir, AcousticReverbKernel, EarlyReflectionNetwork,
    PartitionedIrBank, UniformPartitionedConvolver,
};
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
}
