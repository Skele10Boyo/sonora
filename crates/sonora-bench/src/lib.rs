use std::io::Cursor;
use std::path::Path;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{
    freq_to_cqt_bin, select_safe_physical_output, validate_output_sink_interlock, AudioAnalyzer,
    AudioEndpointInfo, DspChain, EndpointDirection, EqBandCommand, PathologicalRegime,
    ReferenceMasteringSynthesizer, SynthSignalMode, WavIrLoader,
};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BiquadFilterType, DspChainState, EqChannel, EqOverlayMode,
    GlobalCommand, KeyEvent, SoundfieldVenue, TripodOrbitCamera, SOURCE_DIRECT_LABEL,
};
use sonora_presets::find_preset_by_id;
use sonora_render::{
    verify_ieee754_hdr_sanitize_gpu, AudioTexturePacker, FrameCapMode, HeadlessRenderContext,
    QualityProfile, SonoraRenderer, MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;

pub fn run_all_stage_f2_gates(fuzz_frames: usize, bench_throughput: bool) -> Result<(), String> {
    let total_start = Instant::now();

    gate_cold_boot_dry_safety()?;
    gate_virtual_cable_feedback_interlock()?;
    gate_shift_b_5ms_panic_bypass()?;
    gate_pathological_fuzzer(fuzz_frames)?;
    gate_cqt_and_acoustic_accuracy()?;
    gate_wav_ir_and_venue_rt60()?;
    gate_headless_wgpu_group0()?;

    if bench_throughput {
        run_throughput_benchmark()?;
    }

    println!(
        "[PASS] Stage F2/F4 ALL GATES PASSED in {:.2}s",
        total_start.elapsed().as_secs_f64()
    );
    Ok(())
}

fn gate_cold_boot_dry_safety() -> Result<(), String> {
    let t0 = Instant::now();
    let dry = DspChainState::default();
    if !dry.is_source_direct_dry() || dry.operating_label() != SOURCE_DIRECT_LABEL {
        return Err("DspChainState::default() did not initialize to SOURCE DIRECT (DRY)".into());
    }

    let mut prev_wet = DspChainState::default();
    prev_wet.dsp_bypass = false;
    prev_wet.reverb_wet = 0.55;
    prev_wet.dbfb_enabled = true;
    prev_wet.dbfb_gain_db = 8.0;
    prev_wet.graphic_eq_db = [6.0; 10];
    prev_wet.parametric_eq_l[0].gain_db = 6.0;
    prev_wet.soundfield = SoundfieldVenue::Hall1.default_params();

    let booted = DspChainState::cold_boot_from_session(Some(&prev_wet));
    if !booted.is_source_direct_dry() {
        return Err("cold_boot_from_session restored non-dry state".into());
    }

    let app = SonoraApp::new_headless(
        SAMPLE_RATE,
        SynthSignalMode::ReferenceMasterMix,
        Some(&prev_wet),
        false,
    );
    if !app.state.is_source_direct_dry() || !app.dsp_command().is_dsp_bypassed() {
        return Err("SonoraApp cold boot was not SOURCE DIRECT (DRY)".into());
    }

    let mut dsp = DspChain::new(SAMPLE_RATE);
    let mut frames = [[0.1234_f32, -0.5678_f32]; 256];
    let expected = frames;
    dsp.process_stereo_in_place(&mut frames);
    if frames != expected {
        return Err("cold-boot DspChain altered dry audio samples".into());
    }

    println!(
        "[PASS] Gate 1: Cold-Boot Dry Safety ({:.2}ms)",
        t0.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

fn gate_virtual_cable_feedback_interlock() -> Result<(), String> {
    let t0 = Instant::now();
    let ep = |id: &str, name: &str, direction: EndpointDirection| AudioEndpointInfo {
        id: id.into(),
        name: name.into(),
        direction,
        is_default: false,
    };

    let cable_out = ep(
        "wasapi:cap-vb-cable",
        "CABLE Output (VB-Audio Virtual Cable)",
        EndpointDirection::Capture,
    );
    let loopback_realtek = ep(
        "wasapi:realtek-01",
        "Speakers (Realtek(R) Audio)",
        EndpointDirection::LoopbackRender,
    );
    let physical_realtek = ep(
        "wasapi:realtek-01",
        "Speakers (Realtek(R) Audio)",
        EndpointDirection::PhysicalRender,
    );
    let physical_dac = ep(
        "wasapi:usb-dac-99",
        "Headphones (Reference USB DAC)",
        EndpointDirection::PhysicalRender,
    );

    let blocked_sinks = [
        ep("wasapi:1", "VB-Audio Virtual Cable", EndpointDirection::PhysicalRender),
        ep(
            "wasapi:2",
            "CABLE Input (VB-Audio Virtual Cable)",
            EndpointDirection::PhysicalRender,
        ),
        ep("wasapi:3", "Virtual Cable", EndpointDirection::PhysicalRender),
        ep("wasapi:4", "VoiceMeeter Input", EndpointDirection::PhysicalRender),
        ep("", "", EndpointDirection::PhysicalRender),
        ep("default", "Default Output", EndpointDirection::PhysicalRender),
    ];

    for bad in &blocked_sinks {
        if validate_output_sink_interlock(&cable_out, bad).is_ok() {
            return Err(format!("interlock failed to block virtual/default sink {:?}", bad));
        }
    }
    if validate_output_sink_interlock(&loopback_realtek, &physical_realtek).is_ok() {
        return Err("interlock failed to block exact loopback endpoint pair".into());
    }
    if validate_output_sink_interlock(&cable_out, &physical_dac).is_err() {
        return Err("interlock falsely rejected safe physical USB DAC".into());
    }

    let pool = [blocked_sinks[0].clone(), blocked_sinks[1].clone(), physical_dac.clone()];
    let picked = select_safe_physical_output(&cable_out, &pool, None)
        .map_err(|e| format!("safe sink selection failed: {e}"))?;
    if picked.id != physical_dac.id {
        return Err("safe sink selector returned wrong device".into());
    }

    println!(
        "[PASS] Gate 2: Virtual-Cable Feedback Interlock ({:.2}ms)",
        t0.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

fn gate_shift_b_5ms_panic_bypass() -> Result<(), String> {
    let t0 = Instant::now();
    let mut app = SonoraApp::new_headless(
        SAMPLE_RATE,
        SynthSignalMode::CalibrationSine {
            freq_hz: 110.0,
            gain_linear: 0.25,
        },
        None,
        false,
    );
    {
        let cmd = app.dsp_command();
        if let Some(dsp) = app.audio.headless_dsp_mut() {
            dsp.configure_venue_immediate(SoundfieldVenue::Church.default_params());
        }
        cmd.set_reverb_wet(0.45);
        cmd.set_dbfb(true, 8.0);
        cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
            band: 1,
            gain_db: 12.0,
        });
    }

    let mut warm = vec![[0.0_f32; 2]; SAMPLE_RATE as usize];
    app.audio.pump_headless_synth(&mut warm);

    // Trigger Shift+B globally
    if app.handle_key_event(KeyEvent::shift_b()) != Some(GlobalCommand::PanicBypassSourceDirect) {
        return Err("Shift+B did not dispatch PanicBypassSourceDirect".into());
    }
    if !app.state.is_source_direct_dry() {
        return Err("app state did not latch SOURCE DIRECT (DRY) on Shift+B".into());
    }

    let ramp_len = app
        .audio
        .headless_dsp_mut()
        .map(|d| d.panic_ramp_samples())
        .unwrap_or(240);
    if ramp_len != 240 {
        return Err(format!("expected 240-sample (5ms @ 48kHz) ramp, got {ramp_len}"));
    }

    // Feed silence after Shift+B: cosine ramp decays wet tail over [0..240), exact 0.0 from 240 onward.
    let mut silence_tail = vec![[0.0_f32; 2]; 1024];
    app.audio.pump_headless_buffer(&mut silence_tail);

    for (i, frame) in silence_tail[ramp_len..].iter().enumerate() {
        if frame[0] != 0.0 || frame[1] != 0.0 {
            return Err(format!(
                "non-zero wet output {:?} at sample {} (>= 5ms boundary)",
                frame,
                ramp_len + i
            ));
        }
    }

    // Verify passthrough of dry input is bit-exact after bypass latch.
    let mut dry_probe = [[0.33_f32, -0.44_f32]; 128];
    let dry_orig = dry_probe;
    app.audio.pump_headless_buffer(&mut dry_probe);
    if dry_probe != dry_orig {
        return Err("post-Shift+B audio path is not exact dry unity".into());
    }

    println!(
        "[PASS] Gate 3: Shift+B 5ms Panic Bypass ({} samples, {:.2}ms)",
        ramp_len,
        t0.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

fn gate_pathological_fuzzer(frames_per_regime: usize) -> Result<(), String> {
    let t0 = Instant::now();
    let regimes = [
        ("Silence", PathologicalRegime::Silence),
        ("NaN", PathologicalRegime::NaN),
        ("+Infinity", PathologicalRegime::PosInf),
        ("-Infinity", PathologicalRegime::NegInf),
        ("SubnormalDenormal", PathologicalRegime::SubnormalDenormal),
        ("FullScaleSquareClip", PathologicalRegime::FullScaleSquareClip),
        ("DcOffsetPlus5", PathologicalRegime::DcOffsetPlus5),
        ("DiracImpulse", PathologicalRegime::DiracImpulse),
        ("MixedChaos", PathologicalRegime::MixedChaos),
    ];

    let mut packer = AudioTexturePacker::new();
    let chunk_size = 1024usize;
    let mut buf = vec![[0.0_f32; 2]; chunk_size];

    for (label, regime) in regimes {
        let mut dsp = DspChain::new(SAMPLE_RATE);
        dsp.configure_venue_immediate(SoundfieldVenue::Hall1.default_params());
        let cmd = dsp.command_handle();
        cmd.set_reverb_wet(0.35);
        cmd.set_dbfb(true, 6.0);
        cmd.apply_eq_command(EqBandCommand::SetMidSideMode(true));
        cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
            band: 0,
            gain_db: 9.0,
        });
        cmd.apply_eq_command(EqBandCommand::SetParametricBand {
            channel: EqChannel::LeftOrMid,
            band: 2,
            freq_hz: 1000.0,
            gain_db: -6.0,
            q: 1.5,
            filter_type: BiquadFilterType::Peaking,
        });

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut synth =
            ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::PathologicalFuzz(regime));

        let mut remaining = frames_per_regime;
        while remaining > 0 {
            let n = remaining.min(chunk_size);
            synth.fill_stereo(&mut buf[..n]);
            dsp.process_stereo_in_place(&mut buf[..n]);

            for (i, frame) in buf[..n].iter().enumerate() {
                if !frame[0].is_finite() || !frame[1].is_finite() {
                    return Err(format!(
                        "non-finite DSP output {:?} in regime {label} (remaining={remaining}, idx={i})",
                        frame
                    ));
                }
            }

            analyzer.process_stereo_frames(&buf[..n]);
            let snap = rx.read();
            if !snap.all_floats_finite() {
                return Err(format!("non-finite AudioFrameSnapshot in regime {label}"));
            }
            packer.pack(snap);
            if !packer.all_finite() {
                return Err(format!("non-finite Rgba16Float texel/uniform in regime {label}"));
            }

            remaining -= n;
        }
    }

    println!(
        "[PASS] Gate 4: Pathological Audio Fuzzer ({} regimes x {} frames, 0 non-finite floats, {:.2}s)",
        regimes.len(),
        frames_per_regime,
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

fn gate_cqt_and_acoustic_accuracy() -> Result<(), String> {
    let t0 = Instant::now();

    // 1. CQT A4 = 440 Hz -> bin 45 & chroma A (9)
    let a4_snap = analyze_tone(440.0, 0.25, 24_000);
    let (a4_bin, a4_val) = argmax(&a4_snap.cqt_84);
    if a4_bin != 45 {
        return Err(format!("A4 440 Hz locked bin {a4_bin}, expected 45"));
    }
    let a4_nbr = a4_snap.cqt_84[44].max(a4_snap.cqt_84[46]);
    if a4_val / a4_nbr.max(1.0e-6) <= 1.8 {
        return Err(format!("A4 selectivity too low: {a4_val} vs {a4_nbr}"));
    }
    let (chroma_peak, _) = argmax(&a4_snap.chroma_12);
    if chroma_peak != 9 {
        return Err(format!("A4 chroma peak {chroma_peak}, expected 9 (A)"));
    }

    // 2. CQT 1 kHz -> bin 59 (B5 = 987.77 Hz) & centroid ~1000 Hz
    if freq_to_cqt_bin(1000.0) != 59 {
        return Err(format!("freq_to_cqt_bin(1000.0) = {}, expected 59", freq_to_cqt_bin(1000.0)));
    }
    let k1_snap = analyze_tone(1000.0, 0.125_892_54, 28_800); // -18.0 dBFS peak stereo sine
    let (k1_bin, k1_val) = argmax(&k1_snap.cqt_84);
    if k1_bin != 59 {
        return Err(format!("1 kHz locked bin {k1_bin}, expected 59"));
    }
    let k1_nbr = k1_snap.cqt_84[58].max(k1_snap.cqt_84[60]);
    if k1_val / k1_nbr.max(1.0e-6) <= 1.5 {
        return Err(format!("1 kHz selectivity too low: {k1_val} vs {k1_nbr}"));
    }
    if (k1_snap.spectral_centroid_hz - 1000.0).abs() > 25.0 {
        return Err(format!(
            "1 kHz spectral centroid {:.1} Hz out of 1000 +/- 25 Hz",
            k1_snap.spectral_centroid_hz
        ));
    }
    // Check BS.1770-4 loudness for -18 dBFS stereo 1 kHz sine (~ -18.0 LUFS, TP ~ -18.0 dBFS)
    if (k1_snap.momentary_lufs - (-18.0)).abs() > 1.5 {
        return Err(format!(
            "BS.1770-4 momentary_lufs {:.2} LUFS unexpected for -18 dBFS 1 kHz sine",
            k1_snap.momentary_lufs
        ));
    }
    if (k1_snap.true_peak_dbfs - (-18.0)).abs() > 1.0 {
        return Err(format!(
            "true_peak_dbfs {:.2} dBFS unexpected for -18 dBFS 1 kHz sine",
            k1_snap.true_peak_dbfs
        ));
    }

    // 3. Dual-FFT sub-bass pitch separation: 41.20 Hz (E1) + 65.41 Hz (C2) with valley at 52 Hz
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut an = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut dual_buf = vec![[0.0_f32; 2]; 16_384];
    for (i, frame) in dual_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        let s = 0.35 * (2.0 * std::f32::consts::PI * 41.20 * t).sin()
            + 0.35 * (2.0 * std::f32::consts::PI * 65.41 * t).sin();
        *frame = [s, s];
    }
    an.process_stereo_frames(&dual_buf);
    let sub_snap = rx.read();
    let band_for_hz = |hz: f32| -> usize {
        let frac = (hz / 20.0).ln() / (20_000.0_f32 / 20.0).ln();
        (frac * 512.0).floor().clamp(0.0, 511.0) as usize
    };
    let e1_lvl = sub_snap.bands_512_mid[band_for_hz(41.20)];
    let c2_lvl = sub_snap.bands_512_mid[band_for_hz(65.41)];
    let valley_lvl = sub_snap.bands_512_mid[band_for_hz(52.0)];
    if !(e1_lvl > valley_lvl + 0.08 && c2_lvl > valley_lvl + 0.08) {
        return Err(format!(
            "8192-BH sub-bass separation failed: E1={e1_lvl:.3}, valley52={valley_lvl:.3}, C2={c2_lvl:.3}"
        ));
    }

    // 3b. Deeper sub-bass separation: 36.71 Hz (D1) + 73.42 Hz (D2), 6.27 bins apart
    let (tx_d, mut rx_d) = triple_buffer(AudioFrameSnapshot::default());
    let mut an_d = AudioAnalyzer::new(SAMPLE_RATE, tx_d);
    let mut dual_d_buf = vec![[0.0_f32; 2]; 16_384];
    for (i, frame) in dual_d_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        let s = 0.35 * (2.0 * std::f32::consts::PI * 36.71 * t).sin()
            + 0.35 * (2.0 * std::f32::consts::PI * 73.42 * t).sin();
        *frame = [s, s];
    }
    an_d.process_stereo_frames(&dual_d_buf);
    let sub_d_snap = rx_d.read();
    let d1_lvl = sub_d_snap.bands_512_mid[band_for_hz(36.71)];
    let d2_lvl = sub_d_snap.bands_512_mid[band_for_hz(73.42)];
    let valley_52_lvl = sub_d_snap.bands_512_mid[band_for_hz(52.0)];
    if !(d1_lvl > valley_52_lvl + 0.22 && d2_lvl > valley_52_lvl + 0.22) {
        return Err(format!(
            "8192-BH deep sub-bass separation failed: D1={d1_lvl:.3}, valley52={valley_52_lvl:.3}, D2={d2_lvl:.3}"
        ));
    }

    // 4. Phase correlation (+1 in-phase vs -1 out-of-phase)
    if k1_snap.phase_corr_8[4] <= 0.98 {
        return Err(format!("in-phase corr {:.3} <= 0.98", k1_snap.phase_corr_8[4]));
    }
    let (tx2, mut rx2) = triple_buffer(AudioFrameSnapshot::default());
    let mut an2 = AudioAnalyzer::new(SAMPLE_RATE, tx2);
    let mut inv_buf = vec![[0.0_f32; 2]; 8192];
    for (i, f) in inv_buf.iter_mut().enumerate() {
        let s = 0.25 * (2.0 * std::f32::consts::PI * 1000.0 * i as f32 / SAMPLE_RATE as f32).sin();
        *f = [s, -s];
    }
    an2.process_stereo_frames(&inv_buf);
    let inv_snap = rx2.read();
    if inv_snap.phase_corr_8[4] >= -0.98 {
        return Err(format!("out-of-phase corr {:.3} >= -0.98", inv_snap.phase_corr_8[4]));
    }

    println!(
        "[PASS] Gate 5: CQT Lock (440Hz->bin{a4_bin}, 1kHz->bin{k1_bin}), Sub-Bass 8192-FFT, Phase Corr & BS.1770-4 ({:.2}ms)",
        t0.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

fn gate_wav_ir_and_venue_rt60() -> Result<(), String> {
    let t0 = Instant::now();

    // Build 4-ch True-Stereo WAV IR
    let mut wav = Vec::new();
    {
        let spec = hound::WavSpec {
            channels: 4,
            sample_rate: SAMPLE_RATE,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut w = hound::WavWriter::new(Cursor::new(&mut wav), spec)
            .map_err(|e| format!("WavWriter create failed: {e}"))?;
        for i in 0..2048 {
            let env = (-(i as f32) / 300.0).exp();
            w.write_sample(if i == 0 { 1.0 } else { 0.12 * env }).unwrap();
            w.write_sample(0.06 * env).unwrap();
            w.write_sample(-0.06 * env).unwrap();
            w.write_sample(if i == 0 { 1.0 } else { 0.12 * env }).unwrap();
        }
        w.finalize().map_err(|e| format!("WavWriter finalize failed: {e}"))?;
    }
    let ir = WavIrLoader::load_from_bytes(&wav, SAMPLE_RATE)
        .map_err(|e| format!("4-ch WAV IR load failed: {e}"))?;
    if ir.len() != 2048 {
        return Err(format!("unexpected 4-ch IR length {}", ir.len()));
    }

    // Compare CHURCH vs STUDIO tail energy after Dirac impulse
    let measure_tail = |venue: SoundfieldVenue| -> f64 {
        let mut dsp = DspChain::new(SAMPLE_RATE);
        dsp.configure_venue_immediate(venue.default_params());
        dsp.command_handle().set_reverb_wet(0.5);
        let mut buf = vec![[0.0_f32; 2]; SAMPLE_RATE as usize];
        buf[0] = [1.0, 1.0];
        dsp.process_stereo_in_place(&mut buf);
        // Late tail energy between 0.50s and 0.95s
        buf[(SAMPLE_RATE / 2) as usize..(SAMPLE_RATE as usize - 2400)]
            .iter()
            .map(|f| (f[0] as f64) * (f[0] as f64) + (f[1] as f64) * (f[1] as f64))
            .sum()
    };

    let church_tail = measure_tail(SoundfieldVenue::Church);
    let studio_tail = measure_tail(SoundfieldVenue::Studio);
    if !(church_tail > studio_tail * 2.0) {
        return Err(format!(
            "expected CHURCH late tail ({church_tail:.6}) >> STUDIO ({studio_tail:.6})"
        ));
    }

    println!(
        "[PASS] Gate 6: 4-Ch True-Stereo WAV IR & Sony ES RT60 (church/studio={:.1}x, {:.2}ms)",
        church_tail / studio_tail.max(1.0e-12),
        t0.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

fn gate_headless_wgpu_group0() -> Result<(), String> {
    let t0 = Instant::now();
    let mut ctx = HeadlessRenderContext::new_headless()?;
    let snap = analyze_tone(440.0, 0.25, 16_384);
    let vals = ctx.verify_group0_shader_sampling(&snap)?;
    if !vals.iter().all(|v| v.is_finite()) {
        return Err(format!("non-finite wgpu Group 0 shader readback: {vals:?}"));
    }
    if (vals[3] - snap.cqt_84[45]).abs() > 0.02 {
        return Err(format!(
            "GPU CQT bin 45 mismatch: gpu={} vs cpu={}",
            vals[3], snap.cqt_84[45]
        ));
    }

    println!(
        "[PASS] Gate 7: Headless wgpu Group 0 Rgba16Float + WGSL Shader ({}, {:.2}ms)",
        ctx.adapter_name,
        t0.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

fn run_throughput_benchmark() -> Result<(), String> {
    let mut app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    if let Some(dsp) = app.audio.headless_dsp_mut() {
        dsp.configure_venue_immediate(SoundfieldVenue::Hall1.default_params());
    }
    app.dsp_command().set_reverb_wet(0.25);
    app.dsp_command().set_dbfb(true, 4.5);

    let total_frames = SAMPLE_RATE as usize * 10;
    let mut block = [[0.0_f32; 2]; 256];
    let t0 = Instant::now();
    for _ in 0..(total_frames / 256) {
        app.audio.pump_headless_synth(&mut block);
    }
    let elapsed = t0.elapsed().as_secs_f64();
    let rtf = (total_frames as f64 / SAMPLE_RATE as f64) / elapsed.max(1.0e-9);
    println!(
        "[BENCH] Hall1 + DBFB + 15-band EQ + Dual-FFT + 84-CQT + BS.1770-4: {:.2}x realtime ({:.3}s for 10s stereo)",
        rtf, elapsed
    );
    Ok(())
}

fn analyze_tone(freq_hz: f32, gain: f32, frames: usize) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut an = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth = ReferenceMasteringSynthesizer::new(
        SAMPLE_RATE,
        SynthSignalMode::CalibrationSine {
            freq_hz,
            gain_linear: gain,
        },
    );
    let mut buf = vec![[0.0_f32; 2]; frames];
    synth.fill_stereo(&mut buf);
    an.process_stereo_frames(&buf);
    rx.read().clone()
}

fn argmax(slice: &[f32]) -> (usize, f32) {
    slice
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .map(|(i, &v)| (i, v))
        .unwrap_or((0, 0.0))
}

fn dir_size_bytes(path: &Path) -> Result<u64, String> {
    let mut total = 0u64;
    let entries = std::fs::read_dir(path)
        .map_err(|e| format!("read_dir {}: {e}", path.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("dir entry error: {e}"))?;
        let meta = entry
            .metadata()
            .map_err(|e| format!("metadata {}: {e}", entry.path().display()))?;
        if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&entry.path())?);
        } else {
            total = total.saturating_add(meta.len());
        }
    }
    Ok(total)
}

fn glb_triangle_count(path: &Path) -> Result<usize, String> {
    let (doc, _buffers, _images) = gltf::import(path)
        .map_err(|e| format!("gltf::import {} failed: {e}", path.display()))?;
    let mut tris = 0usize;
    for node in doc.nodes() {
        if let Some(mesh) = node.mesh() {
            for prim in mesh.primitives() {
                let count = if let Some(indices) = prim.indices() {
                    indices.count() / 3
                } else if let Some(pos) = prim.get(&gltf::Semantic::Positions) {
                    pos.count() / 3
                } else {
                    0
                };
                tris = tris.saturating_add(count);
            }
        }
    }
    Ok(tris)
}

pub fn run_stage_f3_verification_gate() -> Result<(), String> {
    let total_start = Instant::now();

    // 1. Validate shared base assets budget (< 40 MB) and GLB triangle counts (6k..=22k)
    let assets_dir = Path::new("assets");
    let asset_bytes = dir_size_bytes(assets_dir)?;
    let asset_mb = asset_bytes as f64 / (1024.0 * 1024.0);
    if asset_mb >= 40.0 {
        return Err(format!("assets/ total size {asset_mb:.2} MB exceeds 40 MB budget"));
    }

    let glb_paths = [
        "assets/models/sony_es_reference_deck.glb",
        "assets/models/car_oel_headunit.glb",
        "assets/models/f3_diagnostic_showcase.glb",
    ];
    for p in glb_paths {
        let tris = glb_triangle_count(Path::new(p))?;
        if !(6_000..=22_000).contains(&tris) {
            return Err(format!("{p} triangle count {tris} outside [6000, 22000]"));
        }
        println!("[PASS] F3 Asset: {p} ({tris} tris)");
    }
    println!("[PASS] F3 Asset Budget: assets/ = {asset_mb:.2} MB (< 40.00 MB)");

    // 2. Verify QualityProfile & FrameCapMode nominal-GPU defaults
    if QualityProfile::default() != QualityProfile::NominalDesktop {
        return Err("QualityProfile::default() must be NominalDesktop".into());
    }
    if QualityProfile::NominalDesktop.msaa_samples() != 1 {
        return Err("NominalDesktop must use 1x MSAA".into());
    }
    if FrameCapMode::default() != FrameCapMode::Vsync60
        || FrameCapMode::Vsync60.present_mode() != wgpu::PresentMode::Fifo
    {
        return Err("FrameCapMode default must be Vsync60 (PresentMode::Fifo)".into());
    }
    if QualityProfile::NominalDesktop.internal_render_resolution(5120, 1440) != (2560, 720) {
        return Err("NominalDesktop 5K internal render scale cap mismatch".into());
    }
    println!("[PASS] F3 Quality Defaults: NominalDesktop, 1x MSAA, Fifo 60Hz, 5K -> 2560x720");

    // 3. Create headless renderer + verify IEEE-754 bit-level hdr_sanitize.wgsl
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    verify_ieee754_hdr_sanitize_gpu(&renderer.device, &renderer.queue)?;
    println!(
        "[PASS] F3 IEEE-754 HDR Sanitize GPU Gate ({})",
        renderer.adapter_name
    );

    // 4. Verify active-only VRAM residency across preset switches
    let diag = find_preset_by_id("f3-diagnostic-pbr")
        .ok_or_else(|| "missing preset f3-diagnostic-pbr".to_string())?;
    let car = find_preset_by_id("car-pioneer-oel-p99")
        .ok_or_else(|| "missing preset car-pioneer-oel-p99".to_string())?;

    let diag_glb = Path::new(diag.glb_path.ok_or("f3-diagnostic-pbr missing glb_path")?);
    let car_glb = Path::new(car.glb_path.ok_or("car-pioneer-oel-p99 missing glb_path")?);

    renderer.load_preset_glb(diag_glb, diag.display_kind)?;
    let vram_diag = renderer.vram.total_bytes();
    renderer.load_preset_glb(car_glb, car.display_kind)?;
    let vram_car = renderer.vram.total_bytes();
    renderer.load_preset_glb(diag_glb, diag.display_kind)?;
    let vram_diag_reload = renderer.vram.total_bytes();

    if vram_diag_reload != vram_diag {
        return Err(format!(
            "active-only VRAM leak across preset switch: initial={vram_diag} vs reload={vram_diag_reload}"
        ));
    }
    if vram_diag > MAX_RESIDENT_VRAM_BYTES || vram_car > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "resident VRAM exceeded 250 MB budget: diag={vram_diag}, car={vram_car}"
        ));
    }
    println!(
        "[PASS] F3 Active-Only VRAM Residency: diag={:.2} MB, car={:.2} MB (<= 250 MB)",
        vram_diag as f64 / (1024.0 * 1024.0),
        vram_car as f64 / (1024.0 * 1024.0)
    );

    // 5. Synthesize active ReferenceMasterMix audio snapshot
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut audio_buf = vec![[0.0_f32; 2]; 24_000];
    synth.fill_stereo(&mut audio_buf);
    analyzer.process_stereo_frames(&audio_buf);
    let snap = rx.read().clone();

    // 6. Render headless 1920x1080 diagnostic showcase + Top Studio Bar
    let camera = TripodOrbitCamera::new(diag.tripod, diag.bounds);
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    let mut ui_state = StudioUiState {
        preset_title: diag.title.into(),
        preset_realm: diag.realm,
        audio_device_label: "Ref Mastering Mix".into(),
        dsp_bypass: true,
        eq_overlay: EqOverlayMode::Off,
        quality: renderer.quality,
        bar_opacity: 1.0,
        fps: 60.0,
        frame_ms: 16.6,
        draw_calls: 0,
        ..Default::default()
    };

    let (rgba_1080, tel_1080) =
        renderer.render_offscreen_rgba(1920, 1080, &camera, &snap, |dev, q, enc, view, w, h| {
            ui.render(dev, q, enc, view, w, h, &ui_state, &snap);
        })?;
    if tel_1080.draw_calls == 0 || tel_1080.draw_calls > 15 {
        return Err(format!(
            "1080p draw_calls={} outside [1, 15]",
            tel_1080.draw_calls
        ));
    }
    if tel_1080.internal_res != (1920, 1080) {
        return Err(format!(
            "unexpected 1080p internal_res {:?}",
            tel_1080.internal_res
        ));
    }
    if tel_1080.resident_vram_bytes >= MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "1080p resident VRAM {} >= 250 MB",
            tel_1080.resident_vram_bytes
        ));
    }

    // Verify lit metallic pixels AND cyan/coral VFD pixels exist in render output
    let mut lit_metallic = 0usize;
    let mut vfd_cyan = 0usize;
    let mut vfd_coral = 0usize;
    for px in rgba_1080.chunks_exact(4) {
        let (r, g, b) = (px[0], px[1], px[2]);
        if r > 90 && g > 80 && b > 60 {
            lit_metallic += 1;
        }
        if g > 130 && b > 105 && g > r.saturating_add(30) {
            vfd_cyan += 1;
        }
        if r > 140 && r > g.saturating_add(45) && r > b.saturating_add(55) {
            vfd_coral += 1;
        }
    }
    if lit_metallic < 5_000 {
        return Err(format!("1080p render has too few lit pixels ({lit_metallic})"));
    }
    if vfd_cyan < 50 && vfd_coral < 50 {
        return Err(format!(
            "1080p render missing emissive VFD cyan/coral pixels (cyan={vfd_cyan}, coral={vfd_coral})"
        ));
    }

    let out_1080 = Path::new("artifacts/renders/f3_nominal_pbr.png");
    SonoraRenderer::save_rgba_png(out_1080, 1920, 1080, &rgba_1080)?;
    if std::fs::metadata(out_1080).map(|m| m.len()).unwrap_or(0) < 10_000 {
        return Err("1080p PNG appears empty or truncated".into());
    }
    println!(
        "[PASS] F3 Render 1080p: {} ({} DC, {} tris, {:.2} MB VRAM, lit={} cyan={} coral={})",
        out_1080.display(),
        tel_1080.draw_calls,
        tel_1080.triangles,
        tel_1080.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        lit_metallic,
        vfd_cyan,
        vfd_coral
    );

    // 7. Render headless 5120x1440 (NominalDesktop caps internal scene to 2560x720)
    ui_state.draw_calls = tel_1080.draw_calls;
    ui_state.frame_ms = tel_1080.frame_ms;
    ui_state.fps = tel_1080.fps;
    let (rgba_5k, tel_5k) =
        renderer.render_offscreen_rgba(5120, 1440, &camera, &snap, |dev, q, enc, view, w, h| {
            ui.render(dev, q, enc, view, w, h, &ui_state, &snap);
        })?;
    if tel_5k.internal_res != (2560, 720) || tel_5k.output_res != (5120, 1440) {
        return Err(format!(
            "5K render scaling mismatch: internal={:?}, output={:?}",
            tel_5k.internal_res, tel_5k.output_res
        ));
    }
    if tel_5k.draw_calls == 0 || tel_5k.draw_calls > 15 {
        return Err(format!("5K draw_calls={} outside [1, 15]", tel_5k.draw_calls));
    }
    let out_5k = Path::new("artifacts/renders/f3_nominal_pbr_5k.png");
    SonoraRenderer::save_rgba_png(out_5k, 5120, 1440, &rgba_5k)?;
    if std::fs::metadata(out_5k).map(|m| m.len()).unwrap_or(0) < 10_000 {
        return Err("5K PNG appears empty or truncated".into());
    }
    println!(
        "[PASS] F3 Render 5K: {} (internal={}x{}, output={}x{}, {} DC, {:.2} MB VRAM)",
        out_5k.display(),
        tel_5k.internal_res.0,
        tel_5k.internal_res.1,
        tel_5k.output_res.0,
        tel_5k.output_res.1,
        tel_5k.draw_calls,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0)
    );

    println!(
        "[PASS] Stage F3 ALL GATES PASSED in {:.2}s",
        total_start.elapsed().as_secs_f64()
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stage_f2_full_verification_gate() {
        run_all_stage_f2_gates(100_000, false).expect("Stage F2 verification gate must pass");
    }
}
