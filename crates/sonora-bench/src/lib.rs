pub mod suites;
pub use suites::wave11::render_wave11_audit_pngs;
pub use suites::wave12::render_wave12_audit_pngs;
pub use suites::wave13::render_wave13_audit_pngs;
pub use suites::wave14::render_wave14_audit_pngs;
pub use suites::wave15::render_wave15_audit_pngs;
pub use suites::wave16::render_wave16_audit_pngs;
pub use suites::wave17a::render_wave17a_audit_pngs;
pub use suites::wave17b::render_wave17b_audit_pngs;
pub use suites::wave18a::render_wave18a_audit_pngs;
pub use suites::wave18b::render_wave18b_audit_pngs;
pub use suites::wave19::render_wave19_audit_pngs;
pub use suites::wave20::render_wave20_audit_pngs;
pub use suites::wave21::render_wave21_audit_pngs;
pub use suites::wave22::render_wave22_audit_pngs;
pub use suites::wave_kinematics_cad::render_kinematics_cad_audit_pngs;

use std::collections::HashMap;
use std::io::Cursor;
use std::path::Path;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{
    freq_to_cqt_bin, select_safe_physical_output, validate_output_sink_interlock, AudioAnalyzer,
    AudioEndpointInfo, AudioWorkerCore, DspChain, EndpointDirection, EqBandCommand,
    PathologicalRegime, ReferenceMasteringSynthesizer, SpscStereoRingBuffer, SynthSignalMode,
    TestSignalGenerator, WavIrLoader, WASAPI_IDLE_WATCHDOG_NS,
};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BiquadFilterType, DspChainState, EqChannel, EqOverlayMode,
    GlobalCommand, KeyEvent, PresentationMode, SoundfieldVenue, StudioConfigStore, TestSignalMode,
    TripodOrbitCamera, DEFAULT_PARAMETRIC_5_FREQS_HZ, SEQ_7_TO_ISO_10_IDX, SOURCE_DIRECT_LABEL,
};
use sonora_presets::{
    find_preset_by_id, F3_DIAGNOSTIC_CAR_PRESET, F3_DIAGNOSTIC_ES_PRESET, F3_DIAGNOSTIC_PRESET,
    PRESET_CATALOG,
};
use sonora_render::{
    verify_ieee754_hdr_sanitize_gpu, AudioTexturePacker, ControlAction, Faceplate2dLayout,
    FrameCapMode, HeadlessRenderContext, QualityProfile, SonoraRenderer, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{
    audio_dropdown_row_rect, audio_dropdown_visible_rows, compute_studio_layout,
    test_dropdown_row_rect, StudioUiOverlay, StudioUiState,
};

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

fn shared_assets_size_bytes(assets_dir: &Path) -> Result<u64, String> {
    let models_dir = assets_dir.join("models");
    let mut total = 0u64;
    let entries = std::fs::read_dir(assets_dir)
        .map_err(|e| format!("read_dir {}: {e}", assets_dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("dir entry error: {e}"))?;
        let p = entry.path();
        if p == models_dir {
            continue;
        }
        let meta = entry
            .metadata()
            .map_err(|e| format!("metadata {}: {e}", p.display()))?;
        if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&p)?);
        } else {
            total = total.saturating_add(meta.len());
        }
    }
    Ok(total)
}

pub fn run_stage_f3_verification_gate() -> Result<(), String> {
    let total_start = Instant::now();

    // 1. Validate shared base assets budget (< 40 MB, excluding assets/models/)
    let assets_dir = Path::new("assets");
    let shared_bytes = shared_assets_size_bytes(assets_dir)?;
    let shared_mb = shared_bytes as f64 / (1024.0 * 1024.0);
    if shared_mb >= 40.0 {
        return Err(format!(
            "shared base assets/ (excl. models/) size {shared_mb:.2} MB exceeds 40.00 MB budget"
        ));
    }
    println!(
        "[PASS] F3 Shared Asset Budget: assets/ (excl. models/) = {shared_mb:.2} MB (< 40.00 MB)"
    );

    // 2. Verify QualityProfile & FrameCapMode defaults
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
    println!("[PASS] F3 Quality Defaults: NominalDesktop, 1x MSAA, Fifo 60Hz, Native-DPI 1:1 2D Viewport");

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

    // 4. Verify active-only VRAM residency across native-DPI 2D preset switches
    let diag = &F3_DIAGNOSTIC_PRESET;
    let car = &F3_DIAGNOSTIC_CAR_PRESET;
    let _ = &F3_DIAGNOSTIC_ES_PRESET;

    renderer.load_preset(diag)?;
    let vram_diag = renderer.vram.total_bytes();
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "F3 diagnostic active VRAM {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    renderer.load_preset(car)?;
    let vram_car = renderer.vram.total_bytes();
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "F3 car active VRAM {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    renderer.load_preset(diag)?;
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

    // 6. Render headless 1920x1080 native-DPI 2D diagnostic showcase + Top Studio Control Bar
    let camera = TripodOrbitCamera::new(diag.tripod, diag.bounds);
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    let mut ui_state = StudioUiState {
        preset_id: diag.id.into(),
        preset_title: diag.title.into(),
        preset_realm: diag.realm,
        has_physical_faceplate: diag.has_physical_faceplate,
        audio_device_label: "Ref Mastering Mix".into(),
        audio_stream_active: true,
        audio_live_dbfs: snap.true_peak_dbfs,
        audio_live_level_01: ((snap.true_peak_dbfs + 60.0) / 60.0).clamp(0.0, 1.0),
        dsp_bypass: true,
        eq_overlay: EqOverlayMode::Off,
        quality: renderer.quality,
        bar_opacity: 1.0,
        fps: 60.0,
        frame_ms: 16.6,
        draw_calls: 0,
        ..Default::default()
    };
    if renderer.presentation_mode != PresentationMode::BareSpectrum {
        return Err(format!(
            "SonoraRenderer default presentation_mode must be BareSpectrum, got {:?}",
            renderer.presentation_mode
        ));
    }
    if ui_state.presentation_mode != PresentationMode::BareSpectrum {
        return Err(format!(
            "StudioUiState::default() presentation_mode must be BareSpectrum, got {:?}",
            ui_state.presentation_mode
        ));
    }
    renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;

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

    let mut lit_faceplate = 0usize;
    let mut vfd_cyan = 0usize;
    let mut vfd_coral = 0usize;
    for px in rgba_1080.chunks_exact(4) {
        let (r, g, b) = (px[0], px[1], px[2]);
        if r.max(g).max(b) > 55 {
            lit_faceplate += 1;
        }
        if g > 130 && b > 105 && g > r.saturating_add(30) {
            vfd_cyan += 1;
        }
        if r > 140 && r > g.saturating_add(45) && r > b.saturating_add(55) {
            vfd_coral += 1;
        }
    }
    if lit_faceplate < 5_000 {
        return Err(format!("1080p render has too few lit pixels ({lit_faceplate})"));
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
        lit_faceplate,
        vfd_cyan,
        vfd_coral
    );

    // 7. Render headless 5120x1440 at true 1:1 native-DPI (no 3D downscale cap!)
    ui_state.draw_calls = tel_1080.draw_calls;
    ui_state.frame_ms = tel_1080.frame_ms;
    ui_state.fps = tel_1080.fps;
    let (rgba_5k, tel_5k) =
        renderer.render_offscreen_rgba(5120, 1440, &camera, &snap, |dev, q, enc, view, w, h| {
            ui.render(dev, q, enc, view, w, h, &ui_state, &snap);
        })?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!(
            "5K native-DPI scaling mismatch: internal={:?}, output={:?}",
            tel_5k.internal_res, tel_5k.output_res
        ));
    }
    if tel_5k.draw_calls == 0 || tel_5k.draw_calls > 15 {
        return Err(format!("5K draw_calls={} outside [1, 15]", tel_5k.draw_calls));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "5K resident VRAM {} > 250 MB",
            tel_5k.resident_vram_bytes
        ));
    }
    let out_5k = Path::new("artifacts/renders/f3_nominal_pbr_5k.png");
    SonoraRenderer::save_rgba_png(out_5k, 5120, 1440, &rgba_5k)?;
    if std::fs::metadata(out_5k).map(|m| m.len()).unwrap_or(0) < 10_000 {
        return Err("5K PNG appears empty or truncated".into());
    }
    renderer.top_bar_inset_px = 0.0;
    println!(
        "[PASS] F3 Render 5K (1:1 Native-DPI): {} (internal={}x{}, output={}x{}, {} DC, {:.2} MB VRAM)",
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

fn assert_zero_ui_overlaps(w: u32, h: u32) -> Result<(), String> {
    let states = [
        (false, false, false),
        (true, false, false),
        (false, true, false),
        (false, false, true),
        (true, true, false),
        (true, false, true),
    ];
    for (vault_open, tuning_open, dsp_drawer_open) in states {
        let st = StudioUiState {
            vault_open,
            tuning_open,
            dsp_drawer_open,
            bar_opacity: 1.0,
            ..StudioUiState::default()
        };
        let layout = compute_studio_layout(w, h, &st);
        let ctrls = layout.top_bar_controls();
        for (i, a) in ctrls.iter().enumerate() {
            if a.x < 0.0
                || a.y < 0.0
                || a.right() > w as f32 + 0.01
                || a.bottom() > h as f32 + 0.01
            {
                return Err(format!("UI control {i} out of bounds at {w}x{h}: {a:?}"));
            }
            for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                if a.intersects(*b) {
                    return Err(format!(
                        "UI controls {i} & {j} overlap at {w}x{h} (vault={vault_open}, tuning={tuning_open}, dsp={dsp_drawer_open})"
                    ));
                }
            }
        }
        if let Some(vr) = layout.atlas_drawer_rect {
            if vr.intersects(layout.top_bar_bounds) {
                return Err(format!("Vault overlaps Swiss Telemetry Strip at {w}x{h}"));
            }
            for (i, a) in layout.realm_tabs.iter().enumerate() {
                for (j, b) in layout.realm_tabs.iter().enumerate().skip(i + 1) {
                    if a.intersects(*b) {
                        return Err(format!("Vault filter tabs {i} & {j} overlap at {w}x{h}"));
                    }
                }
            }
        }
        if let Some(tr) = layout.tuning_drawer_rect {
            if tr.intersects(layout.top_bar_bounds) {
                return Err(format!("Bottom deck overlaps Swiss Telemetry Strip at {w}x{h}"));
            }
        }
        if let (Some(vr), Some(tr)) = (layout.atlas_drawer_rect, layout.tuning_drawer_rect) {
            if vr.intersects(tr) {
                return Err(format!("Vault and bottom deck overlap at {w}x{h}"));
            }
        }
        if !vault_open {
            for &(ax, ay) in &[(4.0_f32, 4.0_f32), (w as f32 - 4.0, 4.0), (4.0, h as f32 - 4.0), (w as f32 - 4.0, h as f32 - 4.0)] {
                let co = sonora_ui::DiegeticCalloutState::engaged_now(
                    "Knob_Volume".into(),
                    "OUTPUT".into(),
                    "+0.0 dB".into(),
                    0.5,
                    true,
                    true,
                    (ax, ay),
                    16.0,
                    24.0,
                );
                let cl = sonora_ui::compute_diegetic_callout_layout(w, h, &layout, 1.0, &co);
                let r = cl.tag_rect;
                if r.x < 0.0 || r.y < 0.0 || r.right() > w as f32 + 0.01 || r.bottom() > h as f32 + 0.01 {
                    return Err(format!("Diegetic callout out of bounds at {w}x{h} anchor=({ax},{ay}): {r:?}"));
                }
                if r.intersects(layout.top_bar_bounds) {
                    return Err(format!("Diegetic callout overlaps telemetry strip at {w}x{h}"));
                }
                if let Some(tr) = layout.tuning_drawer_rect {
                    if r.intersects(tr) {
                        return Err(format!("Diegetic callout overlaps bottom deck at {w}x{h}"));
                    }
                }
            }
        }
    }

    // Phase 1 Mouse-First Top Control Bar: Audio dropdown, Test dropdown, and Tune popover
    let mock_audio_sources = vec![
        "System Audio (Default Output)".to_string(),
        "[Loopback] Speakers (Realtek(R) Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
        "[Loopback] HDMI Monitor".to_string(),
        "[Input] Microphone (USB)".to_string(),
        "[Input] Line In".to_string(),
    ];
    for (audio_menu_open, test_menu_open, tuning_open) in [
        (true, false, false),
        (false, true, false),
        (false, false, true),
    ] {
        let st = StudioUiState {
            top_bar_pinned: true,
            bar_opacity: 1.0,
            audio_sources: mock_audio_sources.clone(),
            audio_menu_open,
            test_menu_open,
            tuning_open,
            tuning_params: vec![
                ("SENS".into(), "50%".into(), 0.5),
                ("DECAY".into(), "40%".into(), 0.4),
                ("BLOOM".into(), "60%".into(), 0.6),
            ],
            ..StudioUiState::default()
        };
        let layout = compute_studio_layout(w, h, &st);
        let ctrls = layout.top_bar_controls();
        for (i, a) in ctrls.iter().enumerate() {
            if a.x < 0.0 || a.y < 0.0 || a.right() > w as f32 + 0.01 || a.bottom() > h as f32 + 0.01 {
                return Err(format!("Phase 1 top bar control {i} out of bounds at {w}x{h}: {a:?}"));
            }
            for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                if a.intersects(*b) {
                    return Err(format!("Phase 1 top bar controls {i} & {j} overlap at {w}x{h}: {a:?} vs {b:?}"));
                }
            }
        }
        if audio_menu_open {
            let menu = layout
                .audio_dropdown_rect
                .ok_or_else(|| format!("audio_dropdown_rect missing at {w}x{h}"))?;
            if menu.intersects(layout.top_bar_bounds)
                || menu.x < 0.0
                || menu.right() > w as f32 + 0.01
                || menu.bottom() > h as f32 + 0.01
            {
                return Err(format!("audio_dropdown_rect invalid/overlaps bar at {w}x{h}: {menu:?}"));
            }
            let vis = audio_dropdown_visible_rows(mock_audio_sources.len());
            let mut rows = Vec::with_capacity(vis + 1);
            for ri in 0..vis {
                rows.push(audio_dropdown_row_rect(menu, ri));
            }
            if let Some(rr) = layout.audio_refresh_rect {
                rows.push(rr);
            }
            for (i, a) in rows.iter().enumerate() {
                if a.x < menu.x - 0.01 || a.right() > menu.right() + 0.01 || a.bottom() > menu.bottom() + 0.01 {
                    return Err(format!("audio dropdown item {i} escaped menu at {w}x{h}: {a:?} vs {menu:?}"));
                }
                for (j, b) in rows.iter().enumerate().skip(i + 1) {
                    if a.intersects(*b) {
                        return Err(format!("audio dropdown items {i} & {j} overlap at {w}x{h}"));
                    }
                }
            }
        }
        if test_menu_open {
            let menu = layout
                .test_dropdown_rect
                .ok_or_else(|| format!("test_dropdown_rect missing at {w}x{h}"))?;
            if menu.intersects(layout.top_bar_bounds)
                || menu.x < 0.0
                || menu.right() > w as f32 + 0.01
                || menu.bottom() > h as f32 + 0.01
            {
                return Err(format!("test_dropdown_rect invalid/overlaps bar at {w}x{h}: {menu:?}"));
            }
            let rows: Vec<_> = (0..TestSignalMode::ALL.len())
                .map(|i| test_dropdown_row_rect(menu, i))
                .collect();
            for (i, a) in rows.iter().enumerate() {
                for (j, b) in rows.iter().enumerate().skip(i + 1) {
                    if a.intersects(*b) {
                        return Err(format!("test dropdown items {i} & {j} overlap at {w}x{h}"));
                    }
                }
            }
        }
        if tuning_open {
            if let (Some(rr), Some(dr)) = (layout.tune_reset_rect, layout.tune_dsp_btn_rect) {
                if rr.intersects(dr) || rr.intersects(layout.top_bar_bounds) || dr.intersects(layout.top_bar_bounds) {
                    return Err(format!("tune popover buttons overlap at {w}x{h}: {rr:?} vs {dr:?}"));
                }
            }
        }
    }

    // Wave 19: DVR Timeline Rule + Ghost Reference DNA E Drawer + Watchmaker 3-tier callouts
    let w19_states = [
        (false, false, false),
        (true, false, false),
        (false, true, false),
        (false, false, true),
        (true, false, true),
    ];
    let w19_tiers_sets = [
        [
            sonora_ui::WatchmakerTierCallout {
                tier_label: "TIER 03".into(),
                detail_text: "138nm MgF2 AR GLASS".into(),
                anchor_px: (w as f32 * 0.44, h as f32 * 0.40),
            },
            sonora_ui::WatchmakerTierCallout {
                tier_label: "TIER 02".into(),
                detail_text: "CNC CONTROLS (6 ACTIVE)".into(),
                anchor_px: (w as f32 * 0.56, h as f32 * 0.48),
            },
            sonora_ui::WatchmakerTierCallout {
                tier_label: "TIER 01".into(),
                detail_text: "RGBA16F HDR DISPLAY (1280x512)".into(),
                anchor_px: (w as f32 * 0.52, h as f32 * 0.42),
            },
        ],
        [
            sonora_ui::WatchmakerTierCallout {
                tier_label: "TIER 03".into(),
                detail_text: "138nm MgF2 AR GLASS".into(),
                anchor_px: (4.0, 12.0),
            },
            sonora_ui::WatchmakerTierCallout {
                tier_label: "TIER 02".into(),
                detail_text: "CNC CONTROLS (6 ACTIVE)".into(),
                anchor_px: (w as f32 - 4.0, h as f32 * 0.5),
            },
            sonora_ui::WatchmakerTierCallout {
                tier_label: "TIER 01".into(),
                detail_text: "RGBA16F HDR DISPLAY (1280x512)".into(),
                anchor_px: (w as f32 - 4.0, h as f32 - 4.0),
            },
        ],
    ];
    for (vault_open, tuning_open, dsp_drawer_open) in w19_states {
        let mut st = StudioUiState {
            vault_open,
            tuning_open,
            dsp_drawer_open,
            explode_t: 1.0,
            bar_opacity: 1.0,
            ..StudioUiState::default()
        };
        st.dvr.is_live = false;
        st.dvr.len = 3_600;
        st.dvr.cursor_frames_back = 852;
        st.ghost_ref.mode = sonora_core::GhostReferenceMode::HarmanNeutralMaster;

        let layout = compute_studio_layout(w, h, &st);
        let dvr_r = layout
            .dvr_track_rect
            .ok_or_else(|| format!("DVR track missing while frozen at {w}x{h}"))?;
        if (dvr_r.h - sonora_ui::DVR_TRACK_HEIGHT_PX).abs() > 0.01
            || dvr_r.x < 0.0
            || dvr_r.y < 0.0
            || dvr_r.right() > w as f32 + 0.01
            || dvr_r.bottom() > h as f32 + 0.01
        {
            return Err(format!("DVR track rect invalid at {w}x{h}: {dvr_r:?}"));
        }
        if dvr_r.intersects(layout.top_bar_bounds) {
            return Err(format!("DVR track overlaps Swiss strip at {w}x{h}"));
        }
        if let Some(vr) = layout.atlas_drawer_rect {
            if dvr_r.intersects(vr) {
                return Err(format!("DVR track overlaps Vault at {w}x{h}"));
            }
        }
        if let Some(tr) = layout.tuning_drawer_rect {
            if dvr_r.intersects(tr) {
                return Err(format!("DVR track overlaps bottom deck at {w}x{h}"));
            }
        }
        if layout.dvr_badge_rect.is_none() || layout.ghost_ref_badge_rect.is_none() {
            return Err(format!("DVR/REF strip badges missing at {w}x{h}"));
        }
        let ctrls = layout.top_bar_controls();
        for (i, a) in ctrls.iter().enumerate() {
            if a.x < 0.0 || a.y < 0.0 || a.right() > w as f32 + 0.01 || a.bottom() > h as f32 + 0.01 {
                return Err(format!("Wave 19 strip cell {i} out of bounds at {w}x{h}: {a:?}"));
            }
            for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                if a.intersects(*b) {
                    return Err(format!(
                        "Wave 19 strip cells {i} & {j} overlap at {w}x{h} (vault={vault_open}, tune={tuning_open}, dsp={dsp_drawer_open})"
                    ));
                }
            }
        }
        if dsp_drawer_open {
            let dr = layout
                .tuning_drawer_rect
                .ok_or_else(|| format!("E drawer rect missing at {w}x{h}"))?;
            let mut inner = vec![
                sonora_ui::dsp_bypass_button_rect(dr),
                sonora_ui::dsp_ghost_graph_rect(dr),
            ];
            for vi in 0..sonora_ui::DSP_DRAWER_VENUES.len() {
                if let Some(p) = sonora_ui::dsp_venue_pill_rect(dr, vi) {
                    inner.push(p);
                }
            }
            for ci in 0..sonora_core::GhostReferenceMode::ALL.len() {
                inner.push(sonora_ui::dsp_ref_chip_rect(dr, ci));
            }
            for bi in 0..10 {
                inner.push(sonora_ui::dsp_eq_band_rect(dr, bi));
            }
            for (i, a) in inner.iter().enumerate() {
                if a.x < dr.x - 0.01
                    || a.right() > dr.right() + 0.01
                    || a.y < dr.y - 0.01
                    || a.bottom() > dr.bottom() + 0.01
                {
                    return Err(format!("E drawer inner rect {i} escaped at {w}x{h}: {a:?} vs {dr:?}"));
                }
                for (j, b) in inner.iter().enumerate().skip(i + 1) {
                    if a.intersects(*b) {
                        return Err(format!(
                            "E drawer inner rects {i} & {j} overlap at {w}x{h}: {a:?} vs {b:?}"
                        ));
                    }
                }
            }
        }
        if !vault_open && !tuning_open {
            let co = sonora_ui::DiegeticCalloutState::engaged_now(
                "Knob_Volume".into(),
                "OUTPUT".into(),
                "+0.0 dB".into(),
                0.5,
                true,
                true,
                (w as f32 * 0.49, h as f32 * 0.45),
                16.0,
                24.0,
            );
            let active_kc = sonora_ui::compute_diegetic_callout_layout(w, h, &layout, 1.0, &co);
            for tiers in &w19_tiers_sets {
                let wl = sonora_ui::compute_watchmaker_callouts_layout(
                    w,
                    h,
                    &layout,
                    1.0,
                    Some(&active_kc),
                    tiers,
                );
                for i in 0..3 {
                    let a = wl[i].tag_rect;
                    if a.x < 0.0 || a.y < 0.0 || a.right() > w as f32 + 0.01 || a.bottom() > h as f32 + 0.01 {
                        return Err(format!("Watchmaker tag {i} out of bounds at {w}x{h}: {a:?}"));
                    }
                    if a.intersects(dvr_r) || a.intersects(layout.top_bar_bounds) || a.intersects(active_kc.tag_rect) {
                        return Err(format!("Watchmaker tag {i} overlaps strip/DVR/knob-callout at {w}x{h}: {a:?}"));
                    }
                    if let Some(tr) = layout.tuning_drawer_rect {
                        if a.intersects(tr) {
                            return Err(format!("Watchmaker tag {i} overlaps E drawer at {w}x{h}: {a:?}"));
                        }
                    }
                    for j in (i + 1)..3 {
                        if a.intersects(wl[j].tag_rect) {
                            return Err(format!(
                                "Watchmaker tags {i} & {j} overlap at {w}x{h}: {a:?} vs {:?}",
                                wl[j].tag_rect
                            ));
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

fn verify_wasapi_callback_stall_decays_to_zero() -> Result<(), String> {
    let ring = std::sync::Arc::new(SpscStereoRingBuffer::with_capacity_pow2(8192));
    let last_cb_ns = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(1_000_000_000));
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let (mut worker, _cmd) = AudioWorkerCore::new(SAMPLE_RATE, ring, last_cb_ns, tx);

    let dt = 1.0_f32 / 60.0;
    let mut now_ns = 1_000_000_000_u64;
    for _ in 0..24 {
        now_ns += 16_666_667;
        worker.tick_worker(now_ns, dt, TestSignalMode::MusicPulse, 0.0);
    }
    let excited = rx.read().clone();
    let excited_peak = excited
        .bands_64_mid
        .iter()
        .copied()
        .fold(0.0_f32, f32::max);
    if excited_peak <= 0.15 {
        return Err(format!(
            "WASAPI stall test: MusicPulse failed to excite bands (peak={excited_peak:.4})"
        ));
    }

    // Simulate Windows WASAPI loopback callback stall (> 35 ms with zero new frames pushed).
    now_ns += WASAPI_IDLE_WATCHDOG_NS + 15_000_000;
    for _ in 0..45 {
        now_ns += 16_666_667;
        worker.tick_worker(now_ns, dt, TestSignalMode::Off, 0.0);
    }
    if !worker.is_callback_stalled() {
        return Err("WASAPI stall test: watchdog did not trip after > 35 ms silence".into());
    }
    let decayed = rx.read().clone();
    let max_res = max_snapshot_silence_residue(&decayed);
    if max_res >= 1.0e-4 {
        return Err(format!(
            "WASAPI stall test: residue {max_res:.6} >= 1e-4 after 0.75s watchdog silence"
        ));
    }
    println!(
        "[PASS] Gate C.0 WASAPI Callback Stall Watchdog: excited_peak={excited_peak:.3}, stalled=true, decayed_max={max_res:.2e} (<1e-4)"
    );
    Ok(())
}

fn verify_silence_drops_to_zero(renderer: &mut SonoraRenderer) -> Result<(), String> {
    let t0 = Instant::now();
    verify_wasapi_callback_stall_decays_to_zero()?;

    let w = 640_u32;
    let h = 360_u32;
    let silence_buf = vec![[0.0_f32; 2]; 800];
    let mut step_buf = vec![[0.0_f32; 2]; 800];

    let mut min_excited = f64::INFINITY;
    let mut sum_excited = 0.0_f64;
    let mut max_excited = 0.0_f64;
    let mut max_base_diff = 0.0_f64;
    let mut max_jitter = 0.0_f64;
    let mut max_snap_res = 0.0_f32;
    let mut failures: Vec<String> = Vec::new();
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("silence_gate_dummy_target"),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    for preset in PRESET_CATALOG {
        renderer.unload_preset();
        renderer.presentation_mode = PresentationMode::BareSpectrum;
        renderer.top_bar_inset_px = 0.0;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.custom_param_norms = [0.5; 3];
        renderer.load_preset(preset)?;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut gen = TestSignalGenerator::new(SAMPLE_RATE, TestSignalMode::MusicPulse);
        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // 3 cold silence frames -> cold_baseline
        let mut snap = rx.read().clone();
        let mut cold_baseline = Vec::new();
        for i in 0..3 {
            analyzer.process_stereo_frames(&silence_buf);
            snap = rx.read().clone();
            if i == 2 {
                let (rgba, _) =
                    renderer.render_offscreen_rgba(w, h, &cam, &snap, |_, _, _, _, _, _| {})?;
                cold_baseline = rgba;
            } else {
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
        }

        // 20 frames MusicPulse -> excited
        let mut excited_px = Vec::new();
        for i in 0..20 {
            gen.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            if i == 19 {
                let (rgba, _) =
                    renderer.render_offscreen_rgba(w, h, &cam, &snap, |_, _, _, _, _, _| {})?;
                excited_px = rgba;
            } else {
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
        }
        let excited_diff = mean_abs_rgb_diff(&excited_px, &cold_baseline);
        min_excited = min_excited.min(excited_diff);
        sum_excited += excited_diff;
        max_excited = max_excited.max(excited_diff);

        // 45 frames (0.75s at deterministic 60 Hz) digital silence -> frame_44 and frame_45
        let mut frame_44 = Vec::new();
        let mut frame_45 = Vec::new();
        for i in 0..45 {
            analyzer.process_stereo_frames(&silence_buf);
            snap = rx.read().clone();
            if i >= 43 {
                let (rgba, _) =
                    renderer.render_offscreen_rgba(w, h, &cam, &snap, |_, _, _, _, _, _| {})?;
                if i == 43 {
                    frame_44 = rgba;
                } else {
                    frame_45 = rgba;
                }
            } else {
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
        }

        let snap_res = max_snapshot_silence_residue(&snap);
        let base_diff = mean_abs_rgb_diff(&frame_45, &cold_baseline);
        let jitter = mean_abs_rgb_diff(&frame_44, &frame_45);
        max_snap_res = max_snap_res.max(snap_res);
        max_base_diff = max_base_diff.max(base_diff);
        max_jitter = max_jitter.max(jitter);

        if excited_diff <= 0.15 || snap_res >= 1.0e-4 || base_diff >= 1.2 || jitter >= 0.35 {
            failures.push(format!(
                "{}: excited={excited_diff:.3} (need >0.15), snap_res={snap_res:.2e} (<1e-4), base_diff={base_diff:.3} (<1.2), jitter={jitter:.3} (<0.35)",
                preset.id
            ));
        }
    }
    renderer.fixed_dt_override = None;

    let mean_excited = sum_excited / PRESET_CATALOG.len().max(1) as f64;
    println!(
        "[TELEMETRY] verify_silence_drops_to_zero ({} presets in {:.2}s): excited_diff min/mean/max = {min_excited:.2}/{mean_excited:.2}/{max_excited:.2}, max_snap_res={max_snap_res:.2e}, max_baseline_diff={max_base_diff:.3}, max_f44_f45_jitter={max_jitter:.3}",
        PRESET_CATALOG.len(),
        t0.elapsed().as_secs_f64()
    );
    if !failures.is_empty() {
        return Err(format!(
            "verify_silence_drops_to_zero failed for {} presets:\n{}",
            failures.len(),
            failures.join("\n")
        ));
    }
    println!(
        "[PASS] Gate C: verify_silence_drops_to_zero {}/{} presets PASSED",
        PRESET_CATALOG.len(),
        PRESET_CATALOG.len()
    );
    Ok(())
}

pub fn run_stage_f4_verification_gate(soak: bool, snapshots: bool) -> Result<(), String> {
    let total_start = Instant::now();

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    // 1. Gate A: Catalog classification (91 total: 39 physical faceplates / 52 bare) & native-DPI 2D rendering
    if PRESET_CATALOG.len() != 91 {
        return Err(format!(
            "expected exactly 91 active presets in PRESET_CATALOG, found {}",
            PRESET_CATALOG.len()
        ));
    }
    let fp_count = PRESET_CATALOG
        .iter()
        .filter(|p| p.has_physical_faceplate)
        .count();
    let bare_count = PRESET_CATALOG.len() - fp_count;
    if fp_count != 39 || bare_count != 52 {
        return Err(format!(
            "expected 39 faceplate / 52 bare presets, got {fp_count} faceplate / {bare_count} bare"
        ));
    }

    let fp_layout = Faceplate2dLayout::compute(
        1920,
        1080,
        sonora_ui::TOP_BAR_HEIGHT_PX,
        PresentationMode::FrontFaceplate2D,
    );
    let fp_h = fp_layout.fp_rect[3];
    let ap_w = fp_layout.ap_rect[2];
    let ap_h = fp_layout.ap_rect[3];
    if ap_w < 0.74 * 1920.0 || ap_h < 0.62 * fp_h {
        return Err(format!(
            "FrontFaceplate2D aperture ratio violation at 1080p: ap={ap_w:.1}x{ap_h:.1}, fp_h={fp_h:.1}"
        ));
    }
    for i in 0..4 {
        let k = fp_layout.knobs[i];
        if fp_layout.hit_test_knob(k[0], k[1]) != Some(i) {
            return Err(format!("FrontFaceplate2D knob {i} hit-test mismatch"));
        }
        let b = fp_layout.buttons[i];
        if fp_layout.hit_test_button((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5) != Some(i) {
            return Err(format!("FrontFaceplate2D button {i} hit-test mismatch"));
        }
    }
    println!(
        "[PASS] Gate A.0 FrontFaceplate2D layout: ap={ap_w:.0}x{ap_h:.0} ({:.1}% vp_w, {:.1}% fp_h), 4 knobs + 4 buttons hit-test OK",
        ap_w / 1920.0 * 100.0,
        ap_h / fp_h * 100.0
    );

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("f4_gate_a_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut audio_buf = vec![[0.0_f32; 2]; 24_000];
    synth.fill_stereo(&mut audio_buf);
    analyzer.process_stereo_frames(&audio_buf);
    let mut snap = rx.read().clone();
    let mut step_buf = vec![[0.0_f32; 2]; 800];

    renderer.top_bar_inset_px = 0.0;
    for preset in PRESET_CATALOG {
        let id = preset.id;
        renderer.presentation_mode = if preset.has_physical_faceplate {
            PresentationMode::FrontFaceplate2D
        } else {
            PresentationMode::BareSpectrum
        };
        renderer.load_preset(preset)?;
        if renderer.active_scene.is_some() {
            return Err(format!("{id}: active_scene must be None in native-DPI 2D engine"));
        }
        let active_vram = renderer.vram.active_preset_bytes;
        if active_vram > MAX_PRESET_VRAM_BYTES {
            return Err(format!(
                "{id}: active preset VRAM {:.2} MB > {:.2} MB",
                active_vram as f64 / (1024.0 * 1024.0),
                MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0)
            ));
        }

        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        let tel = renderer.render_to_view(&dummy_view, 1920, 1080, &cam, &snap, |_, _, _, _, _, _| {});
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());

        if tel.draw_calls != 1 || tel.triangles != 2 {
            return Err(format!(
                "{id}: expected 1 draw call / 2 triangles fullscreen 2D quad, got dc={} tris={}",
                tel.draw_calls, tel.triangles
            ));
        }
        if tel.internal_res != (1920, 1080) {
            return Err(format!(
                "{id}: expected 1:1 internal_res=(1920,1080), got {:?}",
                tel.internal_res
            ));
        }
        if tel.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
            return Err(format!(
                "{id}: total resident VRAM {} > {} MB",
                tel.resident_vram_bytes,
                MAX_RESIDENT_VRAM_BYTES / (1024 * 1024)
            ));
        }
    }
    println!(
        "[PASS] Gate A: All {} presets ({fp_count} faceplate / {bare_count} bare) native-DPI 1920x1080, active_scene=None, dc=1, tris=2, VRAM within budgets",
        PRESET_CATALOG.len()
    );

    // 2. Gate B: SonoraApp cold-boot SOURCE DIRECT, ControlAction -> DSP coupling, persistence, gallery capture
    let mut app =
        SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    if app.ui_state.presentation_mode != PresentationMode::BareSpectrum {
        return Err(format!(
            "Gate B: SonoraApp cold-boot presentation_mode must be BareSpectrum, got {:?}",
            app.ui_state.presentation_mode
        ));
    }
    if !app.state.is_source_direct_dry() || !app.dsp_command().is_dsp_bypassed() {
        return Err("Gate B: SonoraApp did not cold-boot in SOURCE DIRECT (DRY)".into());
    }
    app.apply_control_action(ControlAction::ToggleDbfb, 1.0);
    if !app.dsp_command().is_dbfb_enabled() || app.dsp_command().is_dsp_bypassed() {
        return Err("Gate B: ToggleDbfb did not engage DBFB".into());
    }
    app.apply_control_action(ControlAction::ToggleSurround, 1.0);
    if app.dsp_command().soundfield_venue() == SoundfieldVenue::Bypass {
        return Err("Gate B: ToggleSurround did not engage soundfield".into());
    }
    for b in 0..10 {
        let nv = if b % 2 == 0 { 0.75 } else { 0.25 };
        app.apply_control_action(ControlAction::GraphicEqBand(b), nv);
        let expected_db = (nv - 0.5) * 24.0;
        let got_db = app.dsp_command().graphic_band_db(b);
        if (got_db - expected_db).abs() > 0.1 {
            return Err(format!(
                "Gate B: 10-band EQ[{b}] mismatch got={got_db:.2} expected={expected_db:.2}"
            ));
        }
    }
    for b in 0..5 {
        app.apply_control_action(ControlAction::ParametricEqBand(b), 0.75);
    }
    if app.handle_key_event(KeyEvent::shift_b()) != Some(GlobalCommand::PanicBypassSourceDirect)
        || !app.dsp_command().is_dsp_bypassed()
    {
        return Err("Gate B: Shift+B panic bypass failed".into());
    }

    let tmp_cfg = std::env::temp_dir().join(format!(
        "sonora_f4_studio_cfg_{}.json",
        std::process::id()
    ));
    let _ = std::fs::remove_file(&tmp_cfg);
    app.load_studio_config_from_store(StudioConfigStore::open_path(tmp_cfg.clone()))?;
    app.ui_state.presentation_mode = PresentationMode::FrontFaceplate2D;
    app.ui_state.top_bar_pinned = false;
    app.ui_state.input_gain_db = 6.5;
    app.persist_studio_config()?;

    let mut wet_prev = DspChainState::default();
    wet_prev.dsp_bypass = false;
    wet_prev.dbfb_enabled = true;
    let mut app2 = SonoraApp::new_headless(
        SAMPLE_RATE,
        SynthSignalMode::ReferenceMasterMix,
        Some(&wet_prev),
        false,
    );
    app2.load_studio_config_from_store(StudioConfigStore::open_path(tmp_cfg.clone()))?;
    let _ = std::fs::remove_file(&tmp_cfg);
    if app2.ui_state.presentation_mode != PresentationMode::FrontFaceplate2D
        || app2.ui_state.top_bar_pinned
        || (app2.ui_state.input_gain_db - 6.5).abs() > 0.01
    {
        return Err("Gate B: StudioConfigStore failed to round-trip visual preferences".into());
    }
    if !app2.state.is_source_direct_dry() || !app2.dsp_command().is_dsp_bypassed() {
        return Err("Gate B: visual config load altered cold-boot SOURCE DIRECT invariant".into());
    }

    // Verify clean gallery capture strips top_bar_inset_px and restores it
    let cap_dir = std::env::temp_dir().join(format!("sonora_f4_cap_{}", std::process::id()));
    let _ = std::fs::create_dir_all(&cap_dir);
    renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;
    let cap_preset = find_preset_by_id("hw-ta-e2000").ok_or("missing hw-ta-e2000")?;
    renderer.load_preset(cap_preset)?;
    let cap_cam = TripodOrbitCamera::new(cap_preset.tripod, cap_preset.bounds);
    let (cap_path, _px, _tel) = renderer.capture_clean_gallery_png(
        640,
        360,
        &cap_cam,
        &snap,
        cap_preset.id,
        Some(&cap_dir),
    )?;
    if (renderer.top_bar_inset_px - sonora_ui::TOP_BAR_HEIGHT_PX).abs() > 0.01 {
        return Err("Gate B: capture_clean_gallery_png did not restore top_bar_inset_px".into());
    }
    let _ = std::fs::remove_file(&cap_path);
    let _ = std::fs::remove_dir_all(&cap_dir);
    println!("[PASS] Gate B: Cold-boot DRY, DSP ControlAction coupling, Shift+B, config persistence & gallery capture OK");

    // 3. Gate C: Mandatory WASAPI callback stall + 90-preset verify_silence_drops_to_zero
    verify_silence_drops_to_zero(&mut renderer)?;

    // 4. Gate D: 180-switch native-resize & PresentationMode soak (0-byte leak, 0 UI overlaps, 0 NaN HDR)
    if soak {
        let soak_start = Instant::now();
        let soak_iters = 180usize;
        let viewports = [(390_u32, 844_u32), (1920, 1080), (5120, 1440)];
        let vp_views: Vec<wgpu::TextureView> = viewports
            .iter()
            .map(|&(w, h)| {
                let t = renderer.device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("f4_soak_out"),
                    size: wgpu::Extent3d {
                        width: w,
                        height: h,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: renderer.output_format(),
                    usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                });
                t.create_view(&wgpu::TextureViewDescriptor::default())
            })
            .collect();

        for &(w, h) in &viewports {
            assert_zero_ui_overlaps(w, h)?;
        }
        assert_zero_ui_overlaps(1280, 720)?;
        assert_zero_ui_overlaps(2560, 1440)?;
        assert_zero_ui_overlaps(3440, 1440)?;

        // Measure initial baseline resident VRAM at preset 0 / 1920x1080
        renderer.unload_preset();
        renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;
        renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
        renderer.load_preset(&PRESET_CATALOG[0])?;
        let base_cam = TripodOrbitCamera::new(PRESET_CATALOG[0].tripod, PRESET_CATALOG[0].bounds);
        let init_tel = renderer.render_to_view(&vp_views[1], 1920, 1080, &base_cam, &snap, |_, _, _, _, _, _| {});
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());
        let initial_resident = init_tel.resident_vram_bytes;

        let mut preset_vp_base: HashMap<(usize, usize, bool), u64> = HashMap::new();
        let mut ui_state = StudioUiState::default();
        let mut checked_hdr_pairs = 0usize;

        for iter in 0..soak_iters {
            let p_idx = iter % PRESET_CATALOG.len();
            let v_idx = (p_idx + iter / PRESET_CATALOG.len()) % viewports.len();
            let (w, h) = viewports[v_idx];
            let preset = &PRESET_CATALOG[p_idx];
            let want_fp = iter % 2 == 0 && preset.has_physical_faceplate;
            let mode = if want_fp {
                PresentationMode::FrontFaceplate2D
            } else {
                PresentationMode::BareSpectrum
            };

            synth.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            if !snap.all_floats_finite() {
                return Err(format!("non-finite snapshot during soak iter {iter}"));
            }

            renderer.presentation_mode = mode;
            renderer.load_preset(preset)?;
            if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
                return Err(format!(
                    "soak iter {iter}: active VRAM {} > {} bytes",
                    renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
                ));
            }
            ui_state.preset_id = preset.id.into();
            ui_state.preset_index = p_idx;
            ui_state.preset_title = preset.title.into();
            ui_state.preset_realm = preset.realm;
            ui_state.presentation_mode = mode;
            ui_state.has_physical_faceplate = preset.has_physical_faceplate;

            let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
            let tel = renderer.render_to_view(
                &vp_views[v_idx],
                w,
                h,
                &cam,
                &snap,
                |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                },
            );
            let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());

            if let Some(&base_b) = preset_vp_base.get(&(p_idx, v_idx, want_fp)) {
                if tel.resident_vram_bytes != base_b {
                    return Err(format!(
                        "soak VRAM mismatch iter {iter} ({} @ {w}x{h} fp={want_fp}): cur={} vs base={base_b}",
                        preset.id, tel.resident_vram_bytes
                    ));
                }
            } else {
                preset_vp_base.insert((p_idx, v_idx, want_fp), tel.resident_vram_bytes);
            }

            let bad_px = renderer.count_non_finite_hdr_clean_pixels()?;
            if bad_px > 0 {
                return Err(format!(
                    "{} @ {w}x{h}: {bad_px} non-finite Rgba16Float HDR pixels",
                    preset.id
                ));
            }
            checked_hdr_pairs += 1;
        }

        // Return to initial preset + viewport and assert exact 0-byte leak
        renderer.unload_preset();
        if renderer.vram.active_preset_bytes != 0 {
            return Err(format!(
                "unload_preset leaked {} active bytes",
                renderer.vram.active_preset_bytes
            ));
        }
        renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
        renderer.load_preset(&PRESET_CATALOG[0])?;
        let final_tel = renderer.render_to_view(&vp_views[1], 1920, 1080, &base_cam, &snap, |_, _, _, _, _, _| {});
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());
        if final_tel.resident_vram_bytes != initial_resident {
            return Err(format!(
                "soak return-to-initial VRAM leak: final={} vs initial={} (delta={} bytes)",
                final_tel.resident_vram_bytes,
                initial_resident,
                final_tel.resident_vram_bytes as i64 - initial_resident as i64
            ));
        }
        println!(
            "[PASS] Gate D: {soak_iters}-Switch Native-Resize & Mode Soak ({checked_hdr_pairs} pairs): 0-byte VRAM leak (init={initial_resident}, final={}), 0 UI overlaps, 0 non-finite HDR pixels ({:.2}s)",
            final_tel.resident_vram_bytes,
            soak_start.elapsed().as_secs_f64()
        );
    }

    if snapshots {
        render_phase1_audit_pngs()?;
    }

    println!(
        "[PASS] Stage F4 ALL GATES PASSED in {:.2}s",
        total_start.elapsed().as_secs_f64()
    );
    Ok(())
}

pub fn render_wave01_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 7.5;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.30;
    let gains = [5.5_f32, -2.0, -4.5, 3.0, 6.0];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = gains[i];
        active_dsp.parametric_eq_l[i].q = 0.90;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave01_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("hw-ta-e1000", "hw_ta_e1000"),
        ("hw-ta-e2000", "hw_ta_e2000"),
        ("hw-sony-str-d1011s", "hw_sony_str_d1011s"),
        ("hw-str-av850", "hw_str_av850"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        // Warm up VFD peak-hold caps and dynamic spectrum frames
        for _ in 0..10 {
            synth.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, 1920, 1080, &warmup_cam, &snap, |_, _, _, _, _, _| {});
        }

        // Articulate knobs & active LED button jewels cleanly via O(1) NodeInstanceRecords
        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                match scene.controls[ci].action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::SelectVenue(SoundfieldVenue::Hall1) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    ControlAction::ParametricEqBand(b) => {
                        let nv = (gains[b.min(4)] / 24.0 + 0.5).clamp(0.0, 1.0);
                        scene.set_control_visual(&renderer.queue, ci, nv, false);
                    }
                    ControlAction::BassEq => {
                        scene.set_control_visual(&renderer.queue, ci, 0.72, false);
                    }
                    ControlAction::TrebleEq => {
                        scene.set_control_visual(&renderer.queue, ci, 0.68, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Mastering Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut cyan_px = 0usize;
            let mut coral_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 130 && b > 105 && g > r.saturating_add(30) {
                    cyan_px += 1;
                }
                if r > 140 && r > g.saturating_add(35) && r > b.saturating_add(45) {
                    coral_px += 1;
                }
            }
            if cyan_px < 1_000 || coral_px < 300 {
                return Err(format!(
                    "wave01_{slug}_{pose_tag}: insufficient bright VFD phosphor pixels (cyan={cyan_px}, coral={coral_px})"
                ));
            }
            let out_s = format!("artifacts/renders/wave01_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, cyan={cyan_px}, coral={coral_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 01 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

pub fn render_wave02_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    // Inject distinct L vs R harmonic stereo separation so hw-seq-333's 10L+10R columns visibly diverge
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        frame[0] = (frame[0] * 0.90 + 0.32 * (2.0 * std::f32::consts::PI * 110.0 * t).sin()).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.58 + 0.28 * (2.0 * std::f32::consts::PI * 3400.0 * t).sin()).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.0;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.28;
    let l_curve = [5.5_f32, 4.0, 1.0, -2.5, -4.0, -1.5, 2.5, 5.0, 6.5, 4.5];
    let r_curve = [-3.0_f32, -1.5, 2.0, 4.5, 5.5, 3.0, -1.0, -3.5, 2.0, 6.0];
    active_dsp.graphic_eq_db = l_curve;
    active_dsp.graphic_eq_r_db = r_curve;
    let p_gains = [4.5_f32, -1.5, -3.0, 2.5, 5.0];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 0.88;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = -p_gains[i] * 0.6;
        active_dsp.parametric_eq_r[i].q = 0.88;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave02_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("hw-seq-333", "hw_seq_333"),
        ("hw-seq-711", "hw_seq_711"),
        ("hw-seq-411", "hw_seq_411"),
        ("hw-sony-mhc-99es", "hw_sony_mhc_99es"),
        ("technics-vfd", "technics_vfd"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..10usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.45;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                frame[0] = (frame[0] * 0.92 + 0.34 * (2.0 * std::f32::consts::PI * (85.0 + 30.0 * phase.sin()) * t).sin()).clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.56 + 0.28 * (2.0 * std::f32::consts::PI * (2800.0 + 800.0 * phase.cos()) * t).sin()).clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, 1920, 1080, &warmup_cam, &snap, |_, _, _, _, _, _| {});
        }

        // Articulate 14 3D red-LED fader caps on hw-seq-411 into expressive L/R EQ waves & illuminate active buttons
        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let action = scene.controls[ci].action;
                match action {
                    ControlAction::GraphicFader { channel, band } => {
                        let iso = SEQ_7_TO_ISO_10_IDX[band.min(6)];
                        let db = if channel == EqChannel::LeftOrMid {
                            l_curve[iso]
                        } else {
                            r_curve[iso]
                        };
                        let nv = (db / 24.0 + 0.5).clamp(0.10, 0.90);
                        scene.set_control_visual(&renderer.queue, ci, nv, true);
                    }
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::SelectVenue(SoundfieldVenue::Hall1)
                    | ControlAction::SelectEqChannel(EqChannel::StereoLinked)
                    | ControlAction::RecallEqPreset(0) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    ControlAction::JogShuttle => {
                        scene.set_control_visual(&renderer.queue, ci, 0.62, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut cyan_px = 0usize;
            let mut coral_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 120 && b > 105 && g > r.saturating_add(28) {
                    cyan_px += 1;
                }
                if r > 135 && r > g.saturating_add(32) && r > b.saturating_add(40) {
                    coral_px += 1;
                }
            }
            if cyan_px < 1_000 || coral_px < 250 {
                return Err(format!(
                    "wave02_{slug}_{pose_tag}: insufficient bright VFD phosphor pixels (cyan={cyan_px}, coral={coral_px})"
                ));
            }
            let out_s = format!("artifacts/renders/wave02_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, cyan={cyan_px}, coral={coral_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 02 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNGs for all 4 Wave 03 car audio DIN units.
pub fn render_wave03_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        frame[0] = (frame[0] * 0.90 + 0.30 * (2.0 * std::f32::consts::PI * 95.0 * t).sin()).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.78 + 0.26 * (2.0 * std::f32::consts::PI * 2600.0 * t).sin()).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.0;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.26;
    let car_eq_9: [f32; 9] = [5.5, 4.0, 1.0, -2.5, -4.0, -1.0, 2.5, 5.0, 6.0];
    active_dsp.graphic_eq_db = [6.0, 5.5, 4.0, 1.0, -2.5, -4.0, -1.0, 2.5, 5.0, 6.0];
    active_dsp.graphic_eq_r_db = active_dsp.graphic_eq_db;
    let p_gains = [4.0_f32, -1.0, -2.5, 2.5, 4.5];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 0.85;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_r[i].q = 0.85;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave03_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("car-sony-xe744", "car_sony_xe744"),
        ("car-sony-xe90mk2", "car_sony_xe90mk2"),
        ("car-alpine-3331", "car_alpine_3331"),
        ("car-pioneer-carrozzeria", "car_pioneer_carrozzeria"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..10usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.45;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                frame[0] = (frame[0] * 0.90
                    + 0.34 * (2.0 * std::f32::consts::PI * (80.0 + 35.0 * phase.sin()) * t).sin())
                .clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.80
                    + 0.30 * (2.0 * std::f32::consts::PI * (2400.0 + 900.0 * phase.cos()) * t).sin())
                .clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, 1920, 1080, &warmup_cam, &snap, |_, _, _, _, _, _| {});
        }

        // Articulate 9 micro-faders on XE-90MkII & highlight active micro-keys/Chiclets/knobs
        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let name = scene.controls[ci].name.clone();
                let action = scene.controls[ci].action;
                if let Some(rest) = name.strip_prefix("Fader_") {
                    if let Ok(b) = rest.parse::<usize>() {
                        let db = car_eq_9[b.min(8)];
                        let nv = (db / 16.0 + 0.5).clamp(0.10, 0.92);
                        scene.set_control_visual(&renderer.queue, ci, nv, true);
                        continue;
                    }
                }
                match action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::RecallEqPreset(0) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume => {
                        scene.set_control_visual(&renderer.queue, ci, 0.72, false);
                    }
                    ControlAction::JogShuttle => {
                        scene.set_control_visual(&renderer.queue, ci, 0.62, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut green_cyan_px = 0usize;
            let mut warm_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 110 && (g > r.saturating_add(24) || (b > 115 && g > 140)) {
                    green_cyan_px += 1;
                }
                if r > 130 && r > b.saturating_add(36) && g < 235 {
                    warm_px += 1;
                }
            }
            if green_cyan_px < 1_000 || warm_px < 200 {
                return Err(format!(
                    "wave03_{slug}_{pose_tag}: insufficient bright VFD/LED pixels (green_cyan={green_cyan_px}, warm={warm_px})"
                ));
            }
            let out_s = format!("artifacts/renders/wave03_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, green_cyan={green_cyan_px}, warm={warm_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 03 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNGs for all 4 Wave 04 Pioneer OEL & Sony Black-Panel/Mobile ES units.
pub fn render_wave04_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        frame[0] = (frame[0] * 0.90 + 0.30 * (2.0 * std::f32::consts::PI * 95.0 * t).sin())
            .clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.78 + 0.26 * (2.0 * std::f32::consts::PI * 2600.0 * t).sin())
            .clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.0;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.26;
    active_dsp.graphic_eq_db = [5.5, 4.5, 3.0, 0.5, -2.0, -3.5, -0.5, 2.5, 4.8, 5.8];
    active_dsp.graphic_eq_r_db = active_dsp.graphic_eq_db;
    let p_gains = [4.0_f32, -1.0, -2.5, 2.5, 4.5];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 0.85;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_r[i].q = 0.85;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave04_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("car-pioneer-oel", "car_pioneer_oel"),
        ("car-pioneer-p99rs", "car_pioneer_p99rs"),
        ("car-sony-blackpanel", "car_sony_blackpanel"),
        ("car-sony-xr-c900", "car_sony_xr_c900"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..10usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.45;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                frame[0] = (frame[0] * 0.90
                    + 0.34 * (2.0 * std::f32::consts::PI * (80.0 + 35.0 * phase.sin()) * t).sin())
                .clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.80
                    + 0.30
                        * (2.0 * std::f32::consts::PI * (2400.0 + 900.0 * phase.cos()) * t).sin())
                .clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let action = scene.controls[ci].action;
                match action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::RecallEqPreset(0) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    ControlAction::JogShuttle => {
                        scene.set_control_visual(&renderer.queue, ci, 0.62, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut cool_oel_px = 0usize;
            let mut warm_px = 0usize;
            let mut copper_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if (g > 110 && (b > 110 || g > r.saturating_add(24)))
                    || (r > 200 && g > 205 && b > 215)
                {
                    cool_oel_px += 1;
                }
                if r > 125 && r > b.saturating_add(28) {
                    warm_px += 1;
                }
                if r > 90 && r > g.saturating_add(16) && g > b.saturating_add(8) {
                    copper_px += 1;
                }
            }
            if cool_oel_px < 1_000 || warm_px < 120 {
                return Err(format!(
                    "wave04_{slug}_{pose_tag}: insufficient bright OEL/FL/VFD pixels (cool_oel={cool_oel_px}, warm={warm_px})"
                ));
            }
            if slug == "car_pioneer_p99rs" && pose_tag == "askew" && copper_px < 2_500 {
                return Err(format!(
                    "wave04_car_pioneer_p99rs_askew: copper-plated chassis sides not sufficiently visible (copper_px={copper_px})"
                ));
            }
            let out_s = format!("artifacts/renders/wave04_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, cool_oel={cool_oel_px}, warm={warm_px}, copper={copper_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 04 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNGs for all 4 Wave 05 Alpine & Sony decks.
pub fn render_wave05_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        frame[0] = (frame[0] * 0.90 + 0.30 * (2.0 * std::f32::consts::PI * 95.0 * t).sin())
            .clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.78 + 0.26 * (2.0 * std::f32::consts::PI * 2600.0 * t).sin())
            .clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.0;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.26;
    active_dsp.graphic_eq_db = [5.5, 4.5, 3.0, 0.5, -2.0, -3.5, -0.5, 2.5, 4.8, 5.8];
    active_dsp.graphic_eq_r_db = active_dsp.graphic_eq_db;
    let p_gains = [4.0_f32, -1.0, -2.5, 2.5, 4.5];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 0.85;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_r[i].q = 0.85;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave05_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("car-alpine-7909", "car_alpine_7909"),
        ("car-alpine-cda9887", "car_alpine_cda9887"),
        ("car-sony-cdx-m8800", "car_sony_cdx_m8800"),
        ("car-sony-mobile-es", "car_sony_mobile_es"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..10usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.45;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                frame[0] = (frame[0] * 0.90
                    + 0.34 * (2.0 * std::f32::consts::PI * (80.0 + 35.0 * phase.sin()) * t).sin())
                .clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.80
                    + 0.30
                        * (2.0 * std::f32::consts::PI * (2400.0 + 900.0 * phase.cos()) * t).sin())
                .clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let action = scene.controls[ci].action;
                match action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::RecallEqPreset(0) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut emerald_px = 0usize;
            let mut cyan_white_px = 0usize;
            let mut crimson_px = 0usize;
            let mut gold_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 130 && g > r.saturating_add(30) && g >= b {
                    emerald_px += 1;
                }
                if (b > 150 && g > 120) || (r > 200 && g > 210 && b > 220) {
                    cyan_white_px += 1;
                }
                if r > 150 && r > g.saturating_add(45) && r > b.saturating_add(35) {
                    crimson_px += 1;
                }
                if r > 140 && g > 105 && r > b.saturating_add(30) {
                    gold_px += 1;
                }
            }

            match id {
                "car-alpine-7909" if emerald_px < 1_000 => {
                    return Err(format!("wave05_{slug}_{pose_tag}: insufficient emerald pixels ({emerald_px})"));
                }
                "car-alpine-cda9887" if cyan_white_px < 1_000 => {
                    return Err(format!("wave05_{slug}_{pose_tag}: insufficient Biolite ice-white/cyan pixels ({cyan_white_px})"));
                }
                "car-sony-cdx-m8800" if cyan_white_px < 800 || crimson_px < 300 => {
                    return Err(format!("wave05_{slug}_{pose_tag}: insufficient FL blue/crimson pixels (blue_white={cyan_white_px}, crimson={crimson_px})"));
                }
                "car-sony-mobile-es" if cyan_white_px < 1_500 || gold_px < 1_500 => {
                    return Err(format!("wave05_{slug}_{pose_tag}: insufficient OLED gold/cyan pixels (cyan_white={cyan_white_px}, gold={gold_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave05_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, em={emerald_px}, cw={cyan_white_px}, crim={crimson_px}, gold={gold_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 05 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNGs for all 4 Wave 06 JDM car spectrum decks.
pub fn render_wave06_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("mkdir artifacts/renders: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        frame[0] = (frame[0] * 0.90 + 0.32 * (2.0 * std::f32::consts::PI * 65.0 * t).sin())
            .clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.78 + 0.28 * (2.0 * std::f32::consts::PI * 2600.0 * t).sin())
            .clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.0;
    active_dsp.soundfield = SoundfieldVenue::JazzClub.default_params();
    active_dsp.reverb_wet = 0.26;
    active_dsp.graphic_eq_db = [6.0, 4.8, 3.0, 0.5, -2.0, -3.0, 0.0, 2.8, 5.0, 6.0];
    active_dsp.graphic_eq_r_db = active_dsp.graphic_eq_db;
    let p_gains = [4.0_f32, -1.0, -2.5, 2.5, 4.5];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 0.85;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_r[i].q = 0.85;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave06_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("car-sony-xe8mk2", "car_sony_xe8mk2"),
        ("car-sony-xplod-m630", "car_sony_xplod_m630"),
        ("car-alpine-cda7930", "car_alpine_cda7930"),
        ("car-pioneer-deh-p9400mp", "car_pioneer_deh_p9400mp"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..10usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.45;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                frame[0] = (frame[0] * 0.90
                    + 0.36 * (2.0 * std::f32::consts::PI * (65.0 + 30.0 * phase.sin()) * t).sin())
                .clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.80
                    + 0.32
                        * (2.0 * std::f32::consts::PI * (2600.0 + 950.0 * phase.cos()) * t).sin())
                .clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let action = scene.controls[ci].action;
                match action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::RecallEqPreset(0) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume | ControlAction::JogShuttle => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut emerald_px = 0usize;
            let mut cyan_px = 0usize;
            let mut crimson_px = 0usize;
            let mut gold_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 130 && g > r.saturating_add(30) && g >= b {
                    emerald_px += 1;
                }
                if b > 140 && g > 120 {
                    cyan_px += 1;
                }
                if r > 150 && r > g.saturating_add(45) && r > b.saturating_add(35) {
                    crimson_px += 1;
                }
                if r > 140 && g > 100 && r > b.saturating_add(30) {
                    gold_px += 1;
                }
            }

            match id {
                "car-sony-xe8mk2" if cyan_px < 1_000 || crimson_px < 300 => {
                    return Err(format!("wave06_{slug}_{pose_tag}: insufficient VFD cyan/coral pixels (cyan={cyan_px}, coral={crimson_px})"));
                }
                "car-sony-xplod-m630" if cyan_px < 1_000 || crimson_px < 1_000 => {
                    return Err(format!("wave06_{slug}_{pose_tag}: insufficient Xplod ice-blue/crimson pixels (cyan={cyan_px}, crimson={crimson_px})"));
                }
                "car-alpine-cda7930" if emerald_px < 1_200 => {
                    return Err(format!("wave06_{slug}_{pose_tag}: insufficient Alpine emerald pixels ({emerald_px})"));
                }
                "car-pioneer-deh-p9400mp" if cyan_px < 800 || gold_px < 800 => {
                    return Err(format!("wave06_{slug}_{pose_tag}: insufficient OEL cyan/gold pixels (cyan={cyan_px}, gold={gold_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave06_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, em={emerald_px}, cy={cyan_px}, crim={crimson_px}, gold={gold_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 06 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNGs for all 4 Wave 07 competition car audio decks.
pub fn render_wave07_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("mkdir artifacts/renders: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        // Heavy <80 Hz sub-bass + asymmetric L/R Haas pan for G-Analyzer & Epicenter pulse
        let sub = 0.44 * (2.0 * std::f32::consts::PI * 52.0 * t).sin();
        let high = 0.34 * (2.0 * std::f32::consts::PI * 2800.0 * t).sin();
        frame[0] = (frame[0] * 0.72 + sub + 0.14 * high).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.96 + sub * 0.75 + high).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.5;
    active_dsp.soundfield = SoundfieldVenue::JazzClub.default_params();
    active_dsp.reverb_wet = 0.28;
    active_dsp.graphic_eq_db = [6.5, 5.2, 3.0, -0.5, -2.5, -3.2, 0.4, 3.2, 5.5, 6.2];
    active_dsp.graphic_eq_r_db = active_dsp.graphic_eq_db;
    let p_gains = [4.5_f32, -1.8, -3.0, 3.0, 4.8];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 1.15;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_r[i].q = 1.15;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.78);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave07_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("car-jvc-kameleon", "car_jvc_kameleon"),
        ("car-kenwood-kdc", "car_kenwood_kdc"),
        ("car-eclipse-dsp", "car_eclipse_dsp"),
        ("car-audiocontrol-eqs", "car_audiocontrol_eqs"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..12usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.42;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.48 * (2.0 * std::f32::consts::PI * (52.0 + 14.0 * phase.sin()) * t).sin();
                let high = 0.36 * (2.0 * std::f32::consts::PI * (2800.0 + 1100.0 * phase.cos()) * t).sin();
                frame[0] = (frame[0] * 0.68 + sub + 0.12 * high).clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.98 + sub * 0.72 + high).clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            snap.haas_azimuth_rad = 0.48;
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let action = scene.controls[ci].action;
                match action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::RecallEqPreset(0) => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume | ControlAction::JogShuttle => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Sub/Haas Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut emerald_px = 0usize;
            let mut cyan_blue_px = 0usize;
            let mut crimson_px = 0usize;
            let mut amber_gold_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 130 && g > r.saturating_add(30) && g >= b {
                    emerald_px += 1;
                }
                if b > 140 && (g > 90 || b > r.saturating_add(40)) {
                    cyan_blue_px += 1;
                }
                if r > 145 && r > g.saturating_add(45) && r > b.saturating_add(35) {
                    crimson_px += 1;
                }
                if r > 145 && g > 100 && r > b.saturating_add(30) {
                    amber_gold_px += 1;
                }
            }

            match id {
                "car-jvc-kameleon" if cyan_blue_px < 1_000 || emerald_px < 1_000 || crimson_px < 800 => {
                    return Err(format!("wave07_{slug}_{pose_tag}: insufficient prismatic/crimson PICT pixels (cb={cyan_blue_px}, em={emerald_px}, crim={crimson_px})"));
                }
                "car-kenwood-kdc" if cyan_blue_px < 1_200 || amber_gold_px < 800 => {
                    return Err(format!("wave07_{slug}_{pose_tag}: insufficient eXcelon cyan/amber pixels (cb={cyan_blue_px}, gold={amber_gold_px})"));
                }
                "car-eclipse-dsp" if cyan_blue_px < 1_500 || amber_gold_px < 400 => {
                    return Err(format!("wave07_{slug}_{pose_tag}: insufficient Eclipse cobalt/amber pixels (cb={cyan_blue_px}, gold={amber_gold_px})"));
                }
                "car-audiocontrol-eqs" if emerald_px < 1_500 || crimson_px < 1_500 => {
                    return Err(format!("wave07_{slug}_{pose_tag}: insufficient AudioControl emerald/crimson pixels (em={emerald_px}, crim={crimson_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave07_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, em={emerald_px}, cb={cyan_blue_px}, crim={crimson_px}, gold={amber_gold_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 07 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNGs for all 3 Wave 08 automotive & cockpit flagships.
pub fn render_wave08_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sub = 0.44 * (2.0 * std::f32::consts::PI * 56.0 * t).sin();
        let mid = 0.28 * (2.0 * std::f32::consts::PI * 440.0 * t).sin();
        let high = 0.30 * (2.0 * std::f32::consts::PI * 3600.0 * t).sin();
        frame[0] = (frame[0] * 0.72 + sub + mid * 0.8 + high * 0.25).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.90 + sub * 0.82 + mid * 0.55 + high).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 8.5;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.28;
    active_dsp.graphic_eq_db = [6.0, 4.8, 2.5, -0.5, -2.2, -2.8, 0.8, 3.0, 5.2, 6.0];
    active_dsp.graphic_eq_r_db = active_dsp.graphic_eq_db;
    let p_gains = [4.0_f32, -1.5, -2.5, 2.8, 4.2];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_l[i].q = 1.05;
        active_dsp.parametric_eq_r[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_r[i].gain_db = p_gains[i];
        active_dsp.parametric_eq_r[i].q = 1.05;
    }
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.78);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave08_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("car-jdm-tower", "car_jdm_tower"),
        ("auto8-r34mfd", "auto8_r34mfd"),
        ("cin3d-wangan-cockpit", "cin3d_wangan_cockpit"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        for step in 0..14usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.40;
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.46 * (2.0 * std::f32::consts::PI * (54.0 + 12.0 * phase.sin()) * t).sin();
                let high = 0.34 * (2.0 * std::f32::consts::PI * (3000.0 + 1100.0 * phase.cos()) * t).sin();
                frame[0] = (frame[0] * 0.70 + sub + 0.16 * high).clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.94 + sub * 0.78 + high).clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                let action = scene.controls[ci].action;
                match action {
                    ControlAction::ToggleDbfb
                    | ControlAction::ToggleSurround
                    | ControlAction::SelectVenue(SoundfieldVenue::Hall1)
                    | ControlAction::SelectVenue(SoundfieldVenue::Studio)
                    | ControlAction::EqFlat => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume | ControlAction::JogShuttle => {
                        scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                    }
                    _ => {}
                }
            }
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.pan_pixels(42.0, -18.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut emerald_px = 0usize;
            let mut coral_px = 0usize;
            let mut amber_px = 0usize;
            let mut ruby_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 125 && b > 100 && g > r.saturating_add(28) {
                    emerald_px += 1;
                }
                if r > 140 && r > g.saturating_add(40) && r > b.saturating_add(50) {
                    coral_px += 1;
                }
                if r > 150 && g > 90 && r > b.saturating_add(40) {
                    amber_px += 1;
                }
                if r > 150 && g < 70 && b < 90 {
                    ruby_px += 1;
                }
            }

            match id {
                "car-jdm-tower" if emerald_px < 1_500 || coral_px < 600 => {
                    return Err(format!("wave08_{slug}_{pose_tag}: insufficient emerald/coral VFD pixels (em={emerald_px}, coral={coral_px})"));
                }
                "auto8-r34mfd" if amber_px < 2_500 || ruby_px < 120 => {
                    return Err(format!("wave08_{slug}_{pose_tag}: insufficient Polyphony amber/ruby TFT pixels (amber={amber_px}, ruby={ruby_px})"));
                }
                "cin3d-wangan-cockpit" if emerald_px < 800 || amber_px < 2_000 => {
                    return Err(format!("wave08_{slug}_{pose_tag}: insufficient Wangan VFD/sodium pixels (em={emerald_px}, amber={amber_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave08_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, em={emerald_px}, coral={coral_px}, amber={amber_px}, ruby={ruby_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 08 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNG audit snapshots for all 5 Wave 09
/// mastering bridges, DJ tri-band deck, SDR panadapter, harmonic spiral, and Tektronix RSA5126B DPX.
pub fn render_wave09_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        // Rich harmonic triad (f=110, 2f=220, 3f=330, 440, 880, 1320) + club stems
        let sub = 0.42 * (2.0 * std::f32::consts::PI * 56.0 * t).sin();
        let h_a = 0.28 * (2.0 * std::f32::consts::PI * 220.0 * t).sin()
            + 0.22 * (2.0 * std::f32::consts::PI * 330.0 * t).sin()
            + 0.24 * (2.0 * std::f32::consts::PI * 440.0 * t).sin()
            + 0.16 * (2.0 * std::f32::consts::PI * 660.0 * t).sin();
        let h_hi = 0.24 * (2.0 * std::f32::consts::PI * 1320.0 * t).sin()
            + 0.26 * (2.0 * std::f32::consts::PI * 4200.0 * t).sin();
        frame[0] = (frame[0] * 0.52 + sub + h_a * 0.85 + h_hi * 0.45).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.62 + sub * 0.88 + h_a * 0.65 + h_hi).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 6.0;
    active_dsp.soundfield = SoundfieldVenue::Studio.default_params();
    active_dsp.reverb_wet = 0.22;
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.72);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave09_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("spec-rtsa-dpx", "spec_rtsa_dpx"),
        ("rgb-waveform", "rgb_waveform"),
        ("tele-sdr-waterfall", "tele_sdr_waterfall"),
        ("harmonic-spiral", "harmonic_spiral"),
        ("tonal-balance", "tonal_balance"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // 24 warm-up frames (>= 20) so DPX histogram, scrolling RGB waveform & SDR waterfall build rich history
        for step in 0..24usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.45;
            let burst = if step % 3 == 0 { 0.42 } else { 0.14 };
            let hop_hz = 1800.0 + 1900.0 * (phase * 1.7).sin().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.44 * (2.0 * std::f32::consts::PI * (55.0 + 8.0 * phase.sin()) * t).sin();
                let harm = 0.28 * (2.0 * std::f32::consts::PI * 220.0 * t).sin()
                    + 0.24 * (2.0 * std::f32::consts::PI * 330.0 * t).sin()
                    + 0.26 * (2.0 * std::f32::consts::PI * 440.0 * t).sin()
                    + 0.20 * (2.0 * std::f32::consts::PI * 660.0 * t).sin()
                    + 0.18 * (2.0 * std::f32::consts::PI * 880.0 * t).sin();
                let hi = burst * (2.0 * std::f32::consts::PI * hop_hz * t).sin()
                    + 0.22 * (2.0 * std::f32::consts::PI * 4600.0 * t).sin();
                frame[0] = (frame[0] * 0.45 + sub + harm * 0.85 + hi * 0.55).clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.55 + sub * 0.86 + harm * 0.65 + hi).clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -20.0_f32.to_radians();
        askew_cam.pan_pixels(36.0, -14.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut blue_px = 0usize;
            let mut cyan_em_px = 0usize;
            let mut yellow_gold_px = 0usize;
            let mut ruby_px = 0usize;
            let mut bright_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if b > 125 && b > r.saturating_add(30) {
                    blue_px += 1;
                }
                if g > 115 && (b > 90 || g > r.saturating_add(25)) {
                    cyan_em_px += 1;
                }
                if r > 155 && g > 120 && r > b.saturating_add(35) {
                    yellow_gold_px += 1;
                }
                if r > 145 && g < 85 && b < 100 {
                    ruby_px += 1;
                }
                if r > 170 && g > 170 && b > 170 {
                    bright_px += 1;
                }
            }

            match id {
                "spec-rtsa-dpx"
                    if blue_px < 1_000 || cyan_em_px < 1_500 || yellow_gold_px < 400 || ruby_px < 200 =>
                {
                    return Err(format!(
                        "wave09_{slug}_{pose_tag}: insufficient DPX rainbow pixels (blue={blue_px}, cy_em={cyan_em_px}, y_g={yellow_gold_px}, ruby={ruby_px})"
                    ));
                }
                "rgb-waveform" if ruby_px < 1_200 || cyan_em_px < 1_500 || blue_px < 1_000 => {
                    return Err(format!(
                        "wave09_{slug}_{pose_tag}: insufficient RGB waveform pixels (ruby={ruby_px}, cy_em={cyan_em_px}, blue={blue_px})"
                    ));
                }
                "tele-sdr-waterfall" if blue_px < 2_500 || cyan_em_px < 2_000 || yellow_gold_px < 300 => {
                    return Err(format!(
                        "wave09_{slug}_{pose_tag}: insufficient SDR panadapter/waterfall pixels (blue={blue_px}, cy_em={cyan_em_px}, y_g={yellow_gold_px})"
                    ));
                }
                "harmonic-spiral" if cyan_em_px < 1_200 || blue_px < 800 => {
                    return Err(format!(
                        "wave09_{slug}_{pose_tag}: insufficient harmonic spiral pixels (cy_em={cyan_em_px}, blue={blue_px}, y_g={yellow_gold_px})"
                    ));
                }
                "tonal-balance" if cyan_em_px < 1_200 || bright_px < 500 => {
                    return Err(format!(
                        "wave09_{slug}_{pose_tag}: insufficient tonal balance pixels (cy_em={cyan_em_px}, bright={bright_px})"
                    ));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave09_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, blue={blue_px}, cy_em={cyan_em_px}, y_g={yellow_gold_px}, ruby={ruby_px}, white={bright_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 09 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders and validates 1920x1080 Tripod + Askew PNG audit snapshots for all 5 Wave 10
/// bespoke 3D mastering & harmonic consoles (loudness radar, log spectrogram, hooded M/S
/// vectorscope, 8-band correlometer, and illuminated glass Euler Tonnetz).
pub fn render_wave10_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    let two_pi = 2.0 * std::f32::consts::PI;
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        // C Major triad harmonics + wide stereo quadrature + high shimmer
        let sub = 0.36 * (two_pi * 65.41 * t).sin();
        let triad_m = 0.24 * (two_pi * 130.81 * t).sin()
            + 0.20 * (two_pi * 164.81 * t).sin()
            + 0.22 * (two_pi * 196.00 * t).sin()
            + 0.22 * (two_pi * 261.63 * t).sin()
            + 0.18 * (two_pi * 329.63 * t).sin()
            + 0.18 * (two_pi * 392.00 * t).sin()
            + 0.14 * (two_pi * 523.25 * t).sin()
            + 0.10 * (two_pi * 659.25 * t).sin();
        let side_q = 0.22 * (two_pi * 440.0 * t).cos() + 0.14 * (two_pi * 3600.0 * t).cos();
        let hi_air = 0.16 * (two_pi * 7800.0 * t).sin();
        frame[0] = (frame[0] * 0.40 + sub + triad_m * 0.78 + side_q + hi_air * 0.8).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.40 + sub * 0.94 + triad_m * 0.74 - side_q * 0.65 + hi_air).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    // Wet soundfield active (verifies non-freezing scrolling/radar/phosphor fix) with default MAGMA & M/S P31 modes
    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = false;
    active_dsp.soundfield = SoundfieldVenue::Studio.default_params();
    active_dsp.reverb_wet = 0.22;
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.72);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave10_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let units = [
        ("loudness-radar", "loudness_radar"),
        ("spectrogram", "spectrogram"),
        ("vectorscope", "vectorscope"),
        ("multiband-correlometer", "multiband_correlometer"),
        ("tonnetz-harmony", "tonnetz_harmony"),
    ];

    for (id, slug) in units {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // 24 warm-up frames (>= 20) per unit with tailored harmonic, burst & phase-cancel content
        for step in 0..24usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.38;
            let sweep_hz = 1200.0 + 5200.0 * (phase * 0.85).sin().abs();
            let burst = if step % 3 == 0 { 0.38 } else { 0.16 };
            let invert_mid = id == "multiband-correlometer";
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.38 * (two_pi * 65.41 * t).sin();
                let c_maj = 0.24 * (two_pi * 130.81 * t).sin()
                    + 0.20 * (two_pi * 164.81 * t).sin()
                    + 0.22 * (two_pi * 196.00 * t).sin()
                    + 0.22 * (two_pi * 261.63 * t).sin()
                    + 0.18 * (two_pi * 329.63 * t).sin()
                    + 0.18 * (two_pi * 392.00 * t).sin()
                    + 0.14 * (two_pi * 523.25 * t).sin()
                    + 0.10 * (two_pi * 659.25 * t).sin();
                // 90-degree quadrature stereo signal for rich Lissajous M/S loops
                let quad_l = 0.24 * (two_pi * (330.0 + 50.0 * phase.sin()) * t).sin()
                    + burst * (two_pi * sweep_hz * t).sin();
                let quad_r = 0.24 * (two_pi * (330.0 + 50.0 * phase.sin()) * t).cos()
                    + burst * (two_pi * sweep_hz * t + 1.1).sin();
                let anti_l = if invert_mid {
                    0.46 * (two_pi * 1600.0 * t).sin() + 0.30 * (two_pi * 1950.0 * t).sin()
                } else {
                    0.0
                };
                let hi = 0.14 * (two_pi * 9200.0 * t).sin();
                frame[0] = (frame[0] * 0.34 + sub + c_maj * 0.72 + quad_l * 0.78 + anti_l + hi)
                    .clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.34 + sub * 0.92 + c_maj * 0.68 + quad_r * 0.78 - anti_l + hi * 0.92)
                    .clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -20.0_f32.to_radians();
        askew_cam.pan_pixels(36.0, -14.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;

            let mut blue_px = 0usize;
            let mut cyan_em_px = 0usize;
            let mut yellow_gold_px = 0usize;
            let mut ruby_px = 0usize;
            let mut warm_px = 0usize;
            let mut bright_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if b > 125 && b > r.saturating_add(30) {
                    blue_px += 1;
                }
                if g > 115 && (b > 90 || g > r.saturating_add(25)) {
                    cyan_em_px += 1;
                }
                if r > 155 && g > 120 && r > b.saturating_add(35) {
                    yellow_gold_px += 1;
                }
                if r > 145 && g < 85 && b < 100 {
                    ruby_px += 1;
                }
                if r > 140 && r > b.saturating_add(20) {
                    warm_px += 1;
                }
                if r > 170 && g > 170 && b > 170 {
                    bright_px += 1;
                }
            }

            match id {
                "loudness-radar" if cyan_em_px < 1_000 || blue_px < 600 || bright_px < 400 => {
                    return Err(format!(
                        "wave10_{slug}_{pose_tag}: insufficient loudness radar pixels (cy_em={cyan_em_px}, blue={blue_px}, bright={bright_px})"
                    ));
                }
                "spectrogram" if warm_px < 1_000 || (yellow_gold_px < 500 && ruby_px < 500) || bright_px < 300 => {
                    return Err(format!(
                        "wave10_{slug}_{pose_tag}: insufficient Magma spectrogram pixels (warm={warm_px}, y_g={yellow_gold_px}, ruby={ruby_px}, bright={bright_px})"
                    ));
                }
                "vectorscope" if cyan_em_px < 1_500 || yellow_gold_px < 400 => {
                    return Err(format!(
                        "wave10_{slug}_{pose_tag}: insufficient P31 vectorscope pixels (cy_em={cyan_em_px}, y_g={yellow_gold_px})"
                    ));
                }
                "multiband-correlometer" if cyan_em_px < 1_500 || (ruby_px < 250 && yellow_gold_px < 500) => {
                    return Err(format!(
                        "wave10_{slug}_{pose_tag}: insufficient correlometer pixels (cy_em={cyan_em_px}, ruby={ruby_px}, y_g={yellow_gold_px})"
                    ));
                }
                "tonnetz-harmony" if blue_px < 1_200 || yellow_gold_px < 400 => {
                    return Err(format!(
                        "wave10_{slug}_{pose_tag}: insufficient Tonnetz pixels (blue={blue_px}, y_g={yellow_gold_px})"
                    ));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave10_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, blue={blue_px}, cy_em={cyan_em_px}, y_g={yellow_gold_px}, ruby={ruby_px}, warm={warm_px}, white={bright_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 10 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

fn mean_abs_rgb_diff(a: &[u8], b: &[u8]) -> f64 {
    let n_px = (a.len().min(b.len())) / 4;
    if n_px == 0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    for i in 0..n_px {
        let base = i * 4;
        sum += (a[base] as f64 - b[base] as f64).abs();
        sum += (a[base + 1] as f64 - b[base + 1] as f64).abs();
        sum += (a[base + 2] as f64 - b[base + 2] as f64).abs();
    }
    sum / (n_px * 3) as f64
}

fn max_snapshot_silence_residue(snap: &AudioFrameSnapshot) -> f32 {
    let mut m = 0.0_f32;
    for &v in snap
        .bands_64_l
        .iter()
        .chain(snap.bands_64_r.iter())
        .chain(snap.bands_64_mid.iter())
        .chain(snap.bands_64_side.iter())
        .chain(snap.bands_128_l.iter())
        .chain(snap.bands_128_r.iter())
        .chain(snap.bands_128_mid.iter())
        .chain(snap.bands_128_side.iter())
        .chain(snap.bands_512_l.iter())
        .chain(snap.bands_512_r.iter())
        .chain(snap.bands_512_mid.iter())
        .chain(snap.bands_512_side.iter())
        .chain(snap.cqt_84.iter())
        .chain(snap.cqt_harmonic_84.iter())
        .chain(snap.cqt_percussive_84.iter())
    {
        m = m.max(v.abs());
    }
    m = m.max(snap.fast_transient.abs());
    m = m.max(snap.punch_groove.abs());
    m = m.max(snap.macro_envelope.abs());
    m
}

pub fn render_phase1_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/phase1_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {}: {e}", out_dir.display()))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let w = 1920_u32;
    let h = 1080_u32;
    let mock_sources = vec![
        "System Audio (Default Output)".to_string(),
        "[Loopback] Speakers (Realtek(R) Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C HiFi)".to_string(),
        "[Loopback] LG ULTRAGEAR (NVIDIA HDMI)".to_string(),
        "[Input] Microphone (Shure MV7 USB)".to_string(),
        "[Input] Line In (Focusrite Scarlett)".to_string(),
    ];

    let specs: [(&str, &str, PresentationMode, bool, bool, bool); 11] = [
        (
            "01_hw_ta_e2000_faceplate2d.png",
            "hw-ta-e2000",
            PresentationMode::FrontFaceplate2D,
            false,
            true,
            false,
        ),
        (
            "02_hw_ta_e2000_bare.png",
            "hw-ta-e2000",
            PresentationMode::BareSpectrum,
            false,
            true,
            false,
        ),
        (
            "03_technics_sh8066_faceplate2d.png",
            "technics-sh8066-touch",
            PresentationMode::FrontFaceplate2D,
            false,
            true,
            false,
        ),
        (
            "04_sansui_se9_faceplate2d.png",
            "sansui-se9-servo",
            PresentationMode::FrontFaceplate2D,
            false,
            true,
            false,
        ),
        (
            "05_ndsp_waterfall_bare.png",
            "ndsp-waterfall",
            PresentationMode::BareSpectrum,
            false,
            true,
            false,
        ),
        (
            "06_voxel_noir_shadowbox_bare.png",
            "voxel-noir-shadowbox",
            PresentationMode::BareSpectrum,
            false,
            true,
            false,
        ),
        (
            "07_caustic_granite_river_bare.png",
            "caustic-granite-river",
            PresentationMode::BareSpectrum,
            false,
            true,
            false,
        ),
        (
            "08_pcb_enig_bus_rta_bare.png",
            "pcb-enig-bus-rta",
            PresentationMode::BareSpectrum,
            false,
            true,
            false,
        ),
        (
            "09_hw_ta_e2000_silence.png",
            "hw-ta-e2000",
            PresentationMode::FrontFaceplate2D,
            true,
            true,
            false,
        ),
        (
            "10_ndsp_waterfall_silence.png",
            "ndsp-waterfall",
            PresentationMode::BareSpectrum,
            true,
            true,
            false,
        ),
        (
            "11_top_control_bar_audio_dropdown.png",
            "hw-ta-e2000",
            PresentationMode::FrontFaceplate2D,
            false,
            true,
            true,
        ),
    ];

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("phase1_audit_warmup"),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let silence_buf = vec![[0.0_f32; 2]; 800];
    let mut step_buf = vec![[0.0_f32; 2]; 800];

    for (filename, id, mode, silence_case, show_bar, open_audio_menu) in specs {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing Phase 1 audit preset {id}"))?;
        let preset = &PRESET_CATALOG[preset_idx];
        let eff_mode = preset.effective_presentation_mode(mode);

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        renderer.top_bar_inset_px = if show_bar {
            sonora_ui::TOP_BAR_HEIGHT_PX
        } else {
            0.0
        };
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.custom_param_norms = [0.5; 3];
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.load_preset(preset)?;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut gen = TestSignalGenerator::new(SAMPLE_RATE, TestSignalMode::MusicPulse);
        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        let excite_frames = if id == "ndsp-waterfall" { 40 } else { 24 };
        let mut snap = rx.read().clone();
        for _ in 0..excite_frames {
            gen.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silence_case {
            for _ in 0..45 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ =
                    renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!(
                    "phase1 audit {filename}: silence residue {max_res:.6} >= 1e-4"
                ));
            }
        }

        let live_dbfs = if silence_case {
            -120.0
        } else {
            snap.true_peak_dbfs.clamp(-96.0, 6.0)
        };
        let live_lvl = if silence_case {
            0.0
        } else {
            ((live_dbfs + 60.0) / 60.0).clamp(0.0, 1.0)
        };

        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: preset.has_physical_faceplate,
            top_bar_pinned: show_bar,
            audio_device_label: "System Audio (Default Output)".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: live_dbfs,
            audio_live_level_01: live_lvl,
            audio_stream_active: !silence_case,
            audio_menu_open: open_audio_menu,
            test_signal_mode: if silence_case {
                TestSignalMode::Off
            } else {
                TestSignalMode::MusicPulse
            },
            input_gain_db: 0.0,
            bar_opacity: if show_bar { 1.0 } else { 0.0 },
            dsp_bypass: true,
            ..StudioUiState::default()
        };

        let (rgba, tel) =
            renderer.render_offscreen_rgba(w, h, &cam, &snap, |dev, q, enc, view, uw, uh| {
                ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
            })?;
        let out_path = out_dir.join(filename);
        SonoraRenderer::save_rgba_png(&out_path, w, h, &rgba)?;
        println!(
            "[PASS] Phase1 Audit {} (mode={:?}, in={}x{}, out={}x{}, dc={}, tris={}, dbfs={live_dbfs:.1})",
            out_path.display(),
            eff_mode,
            tel.internal_res.0,
            tel.internal_res.1,
            tel.output_res.0,
            tel.output_res.1,
            tel.draw_calls,
            tel.triangles
        );
    }

    println!(
        "[PASS] Phase 1 11x 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 5 mandatory high-resolution audit PNGs for `hw-ta-e2000` (`Sony ES TA-E2000ESD`)
/// into `artifacts/ta_e2000_audit/` for visual inspection.
pub fn render_ta_e2000_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/ta_e2000_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let mut ui = sonora_ui::StudioUiOverlay::new(
        &renderer.device,
        &renderer.queue,
        renderer.output_format(),
    );

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-ta-e2000")
        .ok_or_else(|| "missing preset hw-ta-e2000".to_string())?;
    let preset = &PRESET_CATALOG[preset_idx];

    const SAMPLE_RATE: u32 = 48_000;
    const STEP_FRAMES: usize = 800;
    let mut step_buf = vec![[0.0_f32; 2]; STEP_FRAMES];
    let silence_buf = vec![[0.0_f32; 2]; STEP_FRAMES];
    let mock_sources = vec![
        "System Audio (Default Output)".to_string(),
        "Studio Interface (Loopback)".to_string(),
    ];

    let specs: [(&str, u32, u32, PresentationMode, bool, bool); 5] = [
        (
            "ta_e2000_faceplate_excited_1080p.png",
            1920,
            1080,
            PresentationMode::FrontFaceplate2D,
            false,
            false,
        ),
        (
            "ta_e2000_faceplate_with_topbar_1080p.png",
            1920,
            1080,
            PresentationMode::FrontFaceplate2D,
            false,
            true,
        ),
        (
            "ta_e2000_faceplate_silent_1080p.png",
            1920,
            1080,
            PresentationMode::FrontFaceplate2D,
            true,
            false,
        ),
        (
            "ta_e2000_bare_1080p.png",
            1920,
            1080,
            PresentationMode::BareSpectrum,
            false,
            false,
        ),
        (
            "ta_e2000_faceplate_1440p.png",
            2560,
            1440,
            PresentationMode::FrontFaceplate2D,
            false,
            false,
        ),
    ];

    for (filename, w, h, mode, silence_case, show_bar) in specs {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("ta_e2000_audit_dummy_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        renderer.top_bar_inset_px = if show_bar {
            sonora_ui::TOP_BAR_HEIGHT_PX
        } else {
            0.0
        };
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.custom_param_norms = [0.5; 3];
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.load_preset(preset)?;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut gen = TestSignalGenerator::new(SAMPLE_RATE, TestSignalMode::MusicPulse);
        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        let mut snap = rx.read().clone();
        for _ in 0..36 {
            gen.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silence_case {
            for _ in 0..45 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ =
                    renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!(
                    "ta-e2000 audit {filename}: silence residue {max_res:.6} >= 1e-4"
                ));
            }
        }

        let live_dbfs = if silence_case {
            -120.0
        } else {
            snap.true_peak_dbfs.clamp(-96.0, 6.0)
        };
        let live_lvl = if silence_case {
            0.0
        } else {
            ((live_dbfs + 60.0) / 60.0).clamp(0.0, 1.0)
        };

        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: preset.has_physical_faceplate,
            top_bar_pinned: show_bar,
            audio_device_label: "System Audio (Default Output)".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: live_dbfs,
            audio_live_level_01: live_lvl,
            audio_stream_active: !silence_case,
            test_signal_mode: if silence_case {
                TestSignalMode::Off
            } else {
                TestSignalMode::MusicPulse
            },
            input_gain_db: 0.0,
            bar_opacity: if show_bar { 1.0 } else { 0.0 },
            dsp_bypass: true,
            ..StudioUiState::default()
        };

        let (rgba, tel) =
            renderer.render_offscreen_rgba(w, h, &cam, &snap, |dev, q, enc, view, uw, uh| {
                if show_bar {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                }
            })?;
        let out_path = out_dir.join(filename);
        SonoraRenderer::save_rgba_png(&out_path, w, h, &rgba)?;
        println!(
            "[PASS] TA-E2000 Audit {} (mode={:?}, in={}x{}, out={}x{}, dc={}, tris={}, dbfs={live_dbfs:.1})",
            out_path.display(),
            eff_mode,
            tel.internal_res.0,
            tel.internal_res.1,
            tel.output_res.0,
            tel.output_res.1,
            tel.draw_calls,
            tel.triangles
        );
    }

    println!(
        "[PASS] TA-E2000 5x high-res audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 5 mandatory HiDPI Floating Smoked-Glass Command Dock & Nano-Banana decal audit PNGs
/// into `artifacts/ui_decal_audit/` (plus an extra Preset Browser inspection PNG).
pub fn render_ui_decal_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/ui_decal_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {} failed: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-ta-e2000")
        .ok_or("missing hw-ta-e2000 in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mut step_buf = vec![[0.0_f32; 2]; 800];
    let silence_buf = vec![[0.0_f32; 2]; 800];
    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
        "[Input] Microphone Array".to_string(),
        "[Input] Line In (Interface)".to_string(),
    ];
    let mock_params = vec![
        ("Space Mix".to_string(), "55%".to_string(), 0.55),
        ("Room Size".to_string(), "68%".to_string(), 0.68),
        ("Air Sheen".to_string(), "42%".to_string(), 0.42),
    ];

    // `(filename, width, height, dpi_scale, show_dock, tune_open, audio_open, vault_open, silent)`
    let specs: [(&str, u32, u32, f32, bool, bool, bool, bool, bool); 6] = [
        ("01_ta_e2000_dock_and_tune_1080p.png", 1920, 1080, 1.0, true, true, false, false, false),
        ("02_ta_e2000_dock_and_tune_1440p_hidpi.png", 2560, 1440, 1.5, true, true, false, false, false),
        ("03_ta_e2000_audio_dropdown_1080p.png", 1920, 1080, 1.0, true, false, true, false, false),
        ("04_ta_e2000_header_branding_closeup.png", 1920, 1080, 1.0, false, false, false, false, false),
        ("05_ta_e2000_silent_zero_1080p.png", 1920, 1080, 1.0, true, false, false, false, true),
        ("06_ta_e2000_preset_browser_1080p.png", 1920, 1080, 1.0, true, false, false, true, false),
    ];

    for (filename, w, h, dpi, show_dock, tune_open, audio_open, vault_open, silence_case) in specs {
        let eff_mode = preset.effective_presentation_mode(PresentationMode::FrontFaceplate2D);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("ui_decal_audit_dummy_target"),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        renderer.top_bar_inset_px = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        let gain_db = if tune_open { 2.0 } else { 0.0 };
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(gain_db);
        renderer.custom_param_norms = [0.55, 0.68, 0.42];
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock);
        renderer.load_preset(preset)?;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut gen = TestSignalGenerator::new(SAMPLE_RATE, TestSignalMode::MusicPulse);
        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        let mut snap = rx.read().clone();
        for _ in 0..36 {
            gen.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silence_case {
            for _ in 0..45 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("ui decal audit {filename}: silence residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silence_case {
            (-120.0, -120.0)
        } else {
            (-8.5, -10.8)
        };
        let live_dbfs = if silence_case { -120.0 } else { dbfs_l.max(dbfs_r) };
        let mut favorites = std::collections::BTreeSet::new();
        favorites.insert("hw-ta-e2000".to_string());

        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: live_dbfs,
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silence_case { 0.0 } else { 0.72 },
            audio_stream_active: !silence_case,
            audio_menu_open: audio_open,
            tuning_open: tune_open,
            vault_open,
            vault_selected_row: 1,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: gain_db,
            bar_opacity: bar_op,
            dsp_bypass: true,
            favorites,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, _tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let out_path = out_dir.join(filename);
        SonoraRenderer::save_rgba_png(&out_path, w, h, &rgba)?;
        println!(
            "[PASS] UI/Decal Audit {} ({w}x{h} @{dpi:.1}x, silent={silence_case})",
            out_path.display()
        );
    }

    println!(
        "[PASS] UI/Decal 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Copies an exact unscaled `1:1` rectangle from `src` (`src_w x src_h` RGBA8) into `dst`
/// (`dst_w x dst_h` RGBA8) at destination offset `(dst_x, dst_y)`. Zero resampling.
fn copy_crop_1to1(
    src: &[u8],
    src_w: u32,
    src_h: u32,
    src_x: u32,
    src_y: u32,
    crop_w: u32,
    crop_h: u32,
    dst: &mut [u8],
    dst_w: u32,
    dst_h: u32,
    dst_x: u32,
    dst_y: u32,
) -> Result<(), String> {
    if src_x + crop_w > src_w || src_y + crop_h > src_h {
        return Err(format!(
            "source crop ({src_x},{src_y} {crop_w}x{crop_h}) out of bounds for {src_w}x{src_h}"
        ));
    }
    if dst_x + crop_w > dst_w || dst_y + crop_h > dst_h {
        return Err(format!(
            "destination blit ({dst_x},{dst_y} {crop_w}x{crop_h}) out of bounds for {dst_w}x{dst_h}"
        ));
    }
    let row_bytes = (crop_w as usize) * 4;
    for row in 0..crop_h {
        let s_off = (((src_y + row) * src_w + src_x) as usize) * 4;
        let d_off = (((dst_y + row) * dst_w + dst_x) as usize) * 4;
        dst[d_off..d_off + row_bytes].copy_from_slice(&src[s_off..s_off + row_bytes]);
    }
    Ok(())
}

/// Renders the 5 mandatory 5K / 5K2K native-pixel crispness audit PNGs and exact unscaled
/// `1000x560` `1:1` pixel crops into `artifacts/5k_crispness_audit/`.
pub fn render_5k_crispness_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/5k_crispness_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {} failed: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-ta-e2000")
        .ok_or("missing hw-ta-e2000 in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    println!("[INFO] adapter device max_texture_dimension_2d = {max_tex_dim}");
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = true;
    active_dsp.dbfb_gain_db = 6.5;
    active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    active_dsp.reverb_wet = 0.28;
    let eq_gains = [5.5_f32, -1.8, -4.2, 3.2, 5.8];
    for i in 0..5 {
        active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
        active_dsp.parametric_eq_l[i].gain_db = eq_gains[i];
        active_dsp.parametric_eq_l[i].q = 0.90;
    }

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("Space Mix".to_string(), "55%".to_string(), 0.55),
        ("Room Size".to_string(), "68%".to_string(), 0.68),
        ("Air Sheen".to_string(), "42%".to_string(), 0.42),
    ];

    let mut step_buf = vec![[0.0_f32; 2]; 800];
    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let mut render_case = |renderer: &mut SonoraRenderer,
                       ui: &mut StudioUiOverlay,
                       w: u32,
                       h: u32,
                       dpi: f32,
                       mode: PresentationMode,
                       show_dock: bool|
     -> Result<(Vec<u8>, sonora_render::FrameTelemetry, sonora_render::faceplates::sony_ta_e2000::SonyTaE2000Layout), String> {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_5k_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.custom_param_norms = [0.55, 0.68, 0.42];
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock);
        renderer.load_preset(preset)?;
        renderer.sync_dsp_state(&active_dsp);

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut gen = TestSignalGenerator::new(SAMPLE_RATE, TestSignalMode::MusicPulse);
        let mut snap = rx.read().clone();
        for _ in 0..36 {
            gen.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: -8.5,
            audio_live_dbfs_l: -8.5,
            audio_live_dbfs_r: -10.8,
            audio_live_level_01: 0.72,
            audio_stream_active: true,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: false,
            dsp_dbfb_enabled: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;

        let layout = sonora_render::faceplates::sony_ta_e2000::SonyTaE2000Layout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 5120x1440 (32:9 5K Super-Ultrawide, dpi = 1.0, FrontFaceplate2D)
    let (rgba_5k, tel_5k, layout_5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!(
            "5K res mismatch: internal={:?} output={:?}",
            tel_5k.internal_res, tel_5k.output_res
        ));
    }
    let exp_vfd_5k = (
        layout_5k.vfd_rect[2].round() as u32,
        layout_5k.vfd_rect[3].round() as u32,
    );
    let exp_deck_5k = (
        layout_5k.deck_rect[2].round() as u32,
        layout_5k.deck_rect[3].round() as u32,
    );
    let got_vfd_5k = renderer
        .wave01_vfd_rt
        .as_ref()
        .map(|rt| (rt.width, rt.height))
        .ok_or("missing wave01_vfd_rt for hw-ta-e2000")?;
    let got_silk_5k = renderer.sony_ta_e2000_fp.silk_dimensions();
    if got_vfd_5k != exp_vfd_5k {
        return Err(format!(
            "5K VFD target mismatch: got={got_vfd_5k:?} expected={exp_vfd_5k:?}"
        ));
    }
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "5K silkscreen size mismatch: got={got_silk_5k:?} expected={exp_deck_5k:?}"
        ));
    }
    println!(
        "[PASS] 5120x1440 Faceplate: internal={:?} vfd={got_vfd_5k:?} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "5K resident VRAM {} exceeds budget {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("01_5k_5120x1440_full.png"), 5120, 1440, &rgba_5k)?;

    // 3. Unscaled 1:1 crop of SONY, ES ingot, SERIES 2000 REFERENCE (1000x560)
    let mut crop_decals = vec![0u8; 1000 * 560 * 4];
    let dx0 = (layout_5k.fascia_rect[0] + 10.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let dy0 = (layout_5k.fascia_rect[1] - 48.0)
        .round()
        .clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, dx0, dy0, 1000, 560, &mut crop_decals, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_header_decals.png"),
        1000,
        560,
        &crop_decals,
    )?;

    // 4. Unscaled 1:1 stacked crop of VFD parametric plot/spectrum/telemetry + button silkscreen (1000x560)
    let mut crop_vfd_btns = vec![0u8; 1000 * 560 * 4];
    // Dark 2 px horizontal separator across rows 338..340
    for y in 338..340 {
        for x in 0..1000 {
            let off = (y * 1000 + x) * 4;
            crop_vfd_btns[off] = 60;
            crop_vfd_btns[off + 1] = 68;
            crop_vfd_btns[off + 2] = 82;
            crop_vfd_btns[off + 3] = 255;
        }
    }
    let vx0 = layout_5k.vfd_rect[0].round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let vy0 = layout_5k.vfd_rect[1].round().clamp(0.0, 1440.0 - 338.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, vx0, vy0, 1000, 338, &mut crop_vfd_btns, 1000, 560, 0, 0)?;
    let bx0 = (layout_5k.buttons[1][0] - 24.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let by0 = (layout_5k.bay_rect[1] + 8.0)
        .round()
        .clamp(0.0, 1440.0 - 220.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, bx0, by0, 1000, 220, &mut crop_vfd_btns, 1000, 560, 0, 340)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_vfd_and_buttons.png"),
        1000,
        560,
        &crop_vfd_btns,
    )?;

    // 2. 5120x2160 (21:9 5K2K Ultrawide, dpi = 1.25, FrontFaceplate2D)
    let (rgba_5k2k, tel_5k2k, layout_5k2k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        2160,
        1.25,
        PresentationMode::FrontFaceplate2D,
        true,
    )?;
    if tel_5k2k.internal_res != (5120, 2160) || tel_5k2k.output_res != (5120, 2160) {
        return Err(format!(
            "5K2K res mismatch: internal={:?} output={:?}",
            tel_5k2k.internal_res, tel_5k2k.output_res
        ));
    }
    let exp_vfd_5k2k = (
        layout_5k2k.vfd_rect[2].round() as u32,
        layout_5k2k.vfd_rect[3].round() as u32,
    );
    let exp_deck_5k2k = (
        layout_5k2k.deck_rect[2].round() as u32,
        layout_5k2k.deck_rect[3].round() as u32,
    );
    let got_vfd_5k2k = renderer
        .wave01_vfd_rt
        .as_ref()
        .map(|rt| (rt.width, rt.height))
        .ok_or("missing wave01_vfd_rt for 5K2K")?;
    let got_silk_5k2k = renderer.sony_ta_e2000_fp.silk_dimensions();
    if got_vfd_5k2k != exp_vfd_5k2k {
        return Err(format!(
            "5K2K VFD target mismatch: got={got_vfd_5k2k:?} expected={exp_vfd_5k2k:?}"
        ));
    }
    if got_silk_5k2k != exp_deck_5k2k {
        return Err(format!(
            "5K2K silkscreen size mismatch: got={got_silk_5k2k:?} expected={exp_deck_5k2k:?}"
        ));
    }
    println!(
        "[PASS] 5120x2160 Faceplate @1.25x: internal={:?} vfd={got_vfd_5k2k:?} silk={got_silk_5k2k:?} vram={:.1} MB / {:.1} MB",
        tel_5k2k.internal_res,
        tel_5k2k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    if tel_5k2k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "5K2K resident VRAM {} exceeds budget {}",
            tel_5k2k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_5k2k_5120x2160_full.png"),
        5120,
        2160,
        &rgba_5k2k,
    )?;

    // 5. BareSpectrum at 5120x1440 — verify full 5120 px native display buffer & crop right edge
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
    )?;
    let got_vfd_bare = renderer
        .wave01_vfd_rt
        .as_ref()
        .map(|rt| (rt.width, rt.height))
        .ok_or("missing wave01_vfd_rt for BareSpectrum")?;
    if got_vfd_bare != (5120, 1440) {
        return Err(format!(
            "BareSpectrum 5K VFD target mismatch: got={got_vfd_bare:?} expected=(5120, 1440)"
        ));
    }
    println!(
        "[PASS] 5120x1440 BareSpectrum: internal={:?} vfd={got_vfd_bare:?} silk={:?} vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.sony_ta_e2000_fp.silk_dimensions(),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    let mut crop_bare = vec![0u8; 1000 * 560 * 4];
    copy_crop_1to1(&rgba_bare, 5120, 1440, 4120, 20, 1000, 560, &mut crop_bare, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_crop_1to1_5k_bare_spectrum.png"),
        1000,
        560,
        &crop_bare,
    )?;

    println!(
        "[PASS] 5K/5K2K crispness audit completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K & 1080p visual audit PNGs for `hw-ta-n77` (`Sony ES TA-N77ES`)
/// into `artifacts/ta_n77es_audit/` (including exact unscaled `1000x560` 1:1 5K pixel crops).
pub fn render_ta_n77es_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/ta_n77es_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {} failed: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-ta-n77")
        .ok_or("missing hw-ta-n77 in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("Attenuator L".to_string(), "86%".to_string(), 0.86),
        ("Attenuator R".to_string(), "80%".to_string(), 0.80),
        ("Lamp Trim".to_string(), "94%".to_string(), 0.94),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool,
                           range_x01: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::sony_ta_n77es::SonyTaN77EsLayout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_ta_n77_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        renderer.ta_n77_state.range_x01 = range_x01;
        renderer.apply_preset_params(&[
            ("atten_left", sonora_core::PresetParamValue::Float(0.86)),
            ("atten_right", sonora_core::PresetParamValue::Float(0.80)),
            ("lamp_warmth", sonora_core::PresetParamValue::Float(0.94)),
        ]);

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Drive distinct asymmetric stereo L/R signal (strong L chord/bass, moderate R melody)
        // so both panoramic needles rest at unmistakably distinct angles on excited renders.
        let sig_gain = if range_x01 { 0.24_f32 } else { 1.0_f32 };
        let mut phase_idx = 0usize;
        for _ in 0..38 {
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let beat = (t * 2.0).sin().abs();
                let l = (0.62 * (2.0 * std::f32::consts::PI * 92.0 * t).sin() * (0.68 + 0.32 * beat)
                    + 0.24 * (2.0 * std::f32::consts::PI * 330.0 * t).sin())
                    * sig_gain;
                let r = (0.28 * (2.0 * std::f32::consts::PI * 196.0 * t).sin() * (0.60 + 0.40 * beat)
                    + 0.14 * (2.0 * std::f32::consts::PI * 880.0 * t).sin())
                    * sig_gain;
                *f = [l.clamp(-0.98, 0.98), r.clamp(-0.98, 0.98)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..60 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("ta-n77es silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
            let params_dbg = renderer.active_controller_params();
            for (k, v) in &params_dbg {
                if (k == "vu_pos_l" || k == "vu_pos_r" || k == "peak_led_l" || k == "peak_led_r")
                    && *v != 0.0
                {
                    return Err(format!("ta-n77es silent audit: {k} = {v:.8} (must be exact 0.0)"));
                }
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-3.6, -11.4)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.80 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::sony_ta_n77es::SonyTaN77EsLayout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_ta_n77es_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("ta-n77es 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.sony_ta_n77_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "ta-n77es 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "ta-n77es 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 TA-N77ES 5K Faceplate: internal={:?} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB params={:?}",
        tel_5k.internal_res,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        renderer.active_controller_params(),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_ta_n77es_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_n77_header_and_plaque.png (1000x560 unscaled 1:1 from 5K)
    // Band 1 (0..112): full-width upper-left SONY + ES + SPONTANEOUS TWIN DRIVE
    // Band 2 (116..226): full-width upper-right STEREO POWER AMPLIFIER / TA-N77ES
    // Band 3 (230..560): centered GIBRALTAR CHASSIS gold/bronze plaque + adjacent fascia
    let mut crop_hdr = vec![0u8; 1000 * 560 * 4];
    for &div_y0 in &[112usize, 226usize] {
        for y in div_y0..(div_y0 + 4) {
            for x in 0..1000 {
                let off = (y * 1000 + x) * 4;
                crop_hdr[off] = 68;
                crop_hdr[off + 1] = 56;
                crop_hdr[off + 2] = 36;
                crop_hdr[off + 3] = 255;
            }
        }
    }
    let lx0 = (l5k.sony_emblem_rect[0] - 28.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let ly0 = (l5k.es_badge_rect[1] + l5k.es_badge_rect[3] * 0.5 - 56.0)
        .round()
        .clamp(0.0, 1440.0 - 112.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, lx0, ly0, 1000, 112, &mut crop_hdr, 1000, 560, 0, 0)?;

    let rx0 = (l5k.model_decal_rect[0] + l5k.model_decal_rect[2] - 972.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let ry0 = (l5k.model_decal_rect[1] + l5k.model_decal_rect[3] * 0.5 - 55.0)
        .round()
        .clamp(0.0, 1440.0 - 110.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx0, ry0, 1000, 110, &mut crop_hdr, 1000, 560, 0, 116)?;

    let gcx = l5k.gibraltar_plaque_rect[0] + l5k.gibraltar_plaque_rect[2] * 0.5;
    let gcy = l5k.gibraltar_plaque_rect[1] + l5k.gibraltar_plaque_rect[3] * 0.5;
    let gx0 = (gcx - 500.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let gy0 = (gcy - 165.0).round().clamp(0.0, 1440.0 - 330.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, gx0, gy0, 1000, 330, &mut crop_hdr, 1000, 560, 0, 230)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_n77_header_and_plaque.png"),
        1000,
        560,
        &crop_hdr,
    )?;

    // 4. 04_crop_1to1_5k_n77_dial_and_needle.png (1000x560 unscaled 1:1 from LEFT wattmeter at 5K)
    let mut crop_dial = vec![0u8; 1000 * 560 * 4];
    let lw = l5k.left_meter_rect;
    let dx0 = (lw[0] + lw[2] * 0.5 - 500.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let dy0 = (lw[1] + lw[3] - 564.0).round().clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, dx0, dy0, 1000, 560, &mut crop_dial, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_n77_dial_and_needle.png"),
        1000,
        560,
        &crop_dial,
    )?;

    // 2. 02_ta_n77es_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
        false,
    )?;
    println!(
        "[PASS] 02 TA-N77ES 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_ta_n77es_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_ta_n77es_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
        true,
    )?;
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "ta-n77es 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 TA-N77ES 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.sony_ta_n77_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_ta_n77es_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_ta_n77es_silent_1080p.png
    let (rgba_silent, tel_silent, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
        false,
    )?;
    println!(
        "[PASS] 06 TA-N77ES 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB params={:?}",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        renderer.active_controller_params(),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_ta_n77es_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] TA-N77ES 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K & 1080p visual audit PNGs for `hw-seq-711` (`Sony SEQ-711`)
/// into `artifacts/seq_711_audit/` (including exact unscaled `1000x560` 1:1 5K pixel crops).
pub fn render_seq_711_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/seq_711_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {} failed: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-seq-711")
        .ok_or("missing hw-seq-711 in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("Core Glow".to_string(), "0.38".to_string(), 0.38),
        ("Etched Grid".to_string(), "0.55".to_string(), 0.55),
        ("Anode Mesh".to_string(), "0.35".to_string(), 0.35),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::sony_seq_711::SonySeq711Layout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_seq_711_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        // Default M1 gentle smile + EQ ON + Spectrum+EQ overlay so both phosphors shine clearly
        renderer.seq_711_state.select_memory(0);
        renderer.seq_711_state.selected_band = 3; // 1 kHz highlighted cursor bracket
        renderer.seq_711_state.eq_on = true;
        renderer.seq_711_state.peak_hold_on = true;
        renderer.seq_711_state.dimmer_idx = 0;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Asymmetric stereo spectrum with musical contour (rows 5..19, no flat-top clipping at 21/21):
        // L emphasizes 63..400 Hz & 2.5 kHz, R emphasizes 400..16 kHz.
        let mut phase_idx = 0usize;
        for _ in 0..32 {
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let tau = std::f32::consts::TAU;
                let env_l = 0.78 + 0.22 * (t * 3.1).sin();
                let env_r = 0.76 + 0.24 * (t * 2.7 + 0.8).cos();
                let l = (0.28 * (tau * 68.0 * t).sin()
                    + 0.22 * (tau * 165.0 * t).sin()
                    + 0.11 * (tau * 405.0 * t).sin()
                    + 0.06 * (tau * 1040.0 * t).sin()
                    + 0.09 * (tau * 2550.0 * t).sin()
                    + 0.03 * (tau * 6350.0 * t).sin()
                    + 0.055 * (tau * 14900.0 * t).sin())
                    * env_l;
                let r = (0.07 * (tau * 72.0 * t).sin()
                    + 0.05 * (tau * 168.0 * t).sin()
                    + 0.16 * (tau * 415.0 * t).sin()
                    + 0.14 * (tau * 1020.0 * t).sin()
                    + 0.08 * (tau * 2520.0 * t).sin()
                    + 0.12 * (tau * 6320.0 * t).sin()
                    + 0.14 * (tau * 14800.0 * t).sin())
                    * env_r;
                *f = [l.clamp(-0.95, 0.95), r.clamp(-0.95, 0.95)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..60 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("seq-711 silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-6.4, -8.8)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.72 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::sony_seq_711::SonySeq711Layout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_seq_711_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("seq-711 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.sony_seq_711_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "seq-711 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "seq-711 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 SEQ-711 5K Faceplate: internal={:?} vfd={}x{} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        l5k.vfd_rect[2].round() as u32,
        l5k.vfd_rect[3].round() as u32,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_seq_711_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_seq711_decals_and_cursor.png (1000x560 unscaled 1:1 from 5K)
    // Band 1 (0..86): SONY chrome wordmark (left 0..498) | SEQ-711 model decal (right 502..1000)
    // Band 2 (90..560): ELECTRONIC CURSOR CONTROL + 4-way cursor pad + MEMORY M1..M5 + cyan LEDs
    let mut crop_ctrl = vec![0u8; 1000 * 560 * 4];
    for y in 86..90 {
        for x in 0..1000 {
            let off = (y * 1000 + x) * 4;
            crop_ctrl[off] = 36;
            crop_ctrl[off + 1] = 88;
            crop_ctrl[off + 2] = 98;
            crop_ctrl[off + 3] = 255;
        }
    }
    for y in 0..86 {
        for x in 498..502 {
            let off = (y * 1000 + x) * 4;
            crop_ctrl[off] = 36;
            crop_ctrl[off + 1] = 88;
            crop_ctrl[off + 2] = 98;
            crop_ctrl[off + 3] = 255;
        }
    }
    let sx0 = (l5k.sony_emblem_rect[0] - 24.0).round().clamp(0.0, 5120.0 - 498.0) as u32;
    let sy0 = (l5k.sony_emblem_rect[1] + l5k.sony_emblem_rect[3] * 0.5 - 43.0)
        .round()
        .clamp(0.0, 1440.0 - 86.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, sx0, sy0, 498, 86, &mut crop_ctrl, 1000, 560, 0, 0)?;

    let mx0 = (l5k.model_decal_rect[0] - 24.0).round().clamp(0.0, 5120.0 - 498.0) as u32;
    let my0 = (l5k.model_decal_rect[1] + l5k.model_decal_rect[3] * 0.5 - 43.0)
        .round()
        .clamp(0.0, 1440.0 - 86.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, mx0, my0, 498, 86, &mut crop_ctrl, 1000, 560, 502, 0)?;

    let cx0 = (l5k.cursor_center_xy[0] - 500.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let cy0 = (l5k.cursor_header_xy[1] - 18.0).round().clamp(0.0, 1440.0 - 470.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, cx0, cy0, 1000, 470, &mut crop_ctrl, 1000, 560, 0, 90)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_seq711_decals_and_cursor.png"),
        1000,
        560,
        &crop_ctrl,
    )?;

    // 4. 04_crop_1to1_5k_seq711_vfd_detail.png (1000x560 unbroken 1:1 from 5K VFD window)
    let mut crop_vfd = vec![0u8; 1000 * 560 * 4];
    let vw5 = l5k.vfd_rect[2].round() as u32;
    let vh5 = l5k.vfd_rect[3].round() as u32;
    let gv5 = sonora_render::displays::vfd_seq_711::VfdSeq711Geometry::compute(vw5, vh5, false);
    let vx0 = (l5k.vfd_rect[0] + gv5.ladder_x0.saturating_sub(110) as f32)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let vy0 = (l5k.vfd_rect[1] + 4.0)
        .round()
        .clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, vx0, vy0, 1000, 560, &mut crop_vfd, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_seq711_vfd_detail.png"),
        1000,
        560,
        &crop_vfd,
    )?;

    // 2. 02_seq_711_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    println!(
        "[PASS] 02 SEQ-711 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_seq_711_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_seq_711_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
    )?;
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "seq-711 5K bare active_preset_bytes {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "seq-711 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 SEQ-711 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB / {:.1} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.sony_seq_711_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_seq_711_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_seq_711_silent_1080p.png (verify 0 lit ice-cyan spectrum bars & 0 peak caps)
    let (rgba_silent, tel_silent, ls) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    let vs_w = ls.vfd_rect[2].round() as u32;
    let vs_h = ls.vfd_rect[3].round() as u32;
    let gv_s = sonora_render::displays::vfd_seq_711::VfdSeq711Geometry::compute(vs_w, vs_h, false);
    let mut silent_cyan_px = 0usize;
    let gy0 = ls.vfd_rect[1].round() as usize + gv_s.grid_y0 as usize;
    let gy1 = gy0 + gv_s.grid_h as usize;
    for &(gx_rel, gw_rel) in &[
        (gv_s.left_grid_x0, gv_s.left_grid_w),
        (gv_s.right_grid_x0, gv_s.right_grid_w),
    ] {
        let x0 = ls.vfd_rect[0].round() as usize + gx_rel as usize;
        let x1 = x0 + gw_rel as usize;
        for y in gy0..gy1 {
            for x in x0..x1 {
                let off = (y * 1920 + x) * 4;
                let r = rgba_silent[off];
                let g = rgba_silent[off + 1];
                let b = rgba_silent[off + 2];
                // Lit ice-cyan bar or ice-white peak cap check inside matrix grids
                if g > 140 && b > 150 && g > r.saturating_add(30) {
                    silent_cyan_px += 1;
                }
                if r > 200 && g > 215 && b > 225 {
                    silent_cyan_px += 1;
                }
            }
        }
    }
    if silent_cyan_px > 0 {
        return Err(format!(
            "seq-711 silent audit: found {silent_cyan_px} lit cyan/white spectrum pixels inside VFD grids (expected 0)"
        ));
    }
    println!(
        "[PASS] 06 SEQ-711 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB silent_cyan_px=0",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_seq_711_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] SEQ-711 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K & 1080p Technics SH-8066 visual audit PNGs into `artifacts/sh_8066_audit/`.
pub fn render_sh_8066_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/sh_8066_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {}: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "technics-sh8066-touch")
        .ok_or("missing technics-sh8066-touch in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("Touch Curve".to_string(), "Vocal".to_string(), 1.0 / 3.0),
        ("EQ-Plus Blend".to_string(), "0.55".to_string(), 0.55),
        ("Range Window".to_string(), "30 dB".to_string(), 0.5),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::technics_sh_8066::TechnicsSh8066Layout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_sh_8066_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.hovered_fp_touch = false;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        // MEMORY 4 user curve with slight L/R split so both bright L and dim/amber R dots show clearly
        renderer.sh_8066_state.select_memory(3);
        renderer.sh_8066_state.channel_mode = sonora_render::Sh8066ChannelMode::StereoLR;
        renderer.sh_8066_state.display_mode = sonora_render::Sh8066DisplayMode::SpectrumPlusEq;
        renderer.sh_8066_state.eq_on = true;
        renderer.sh_8066_state.locked = false;
        renderer.sh_8066_state.live_l_db = [6, 4, 2, 0, -2, -2, 0, 2, 4, 6, 8, 6];
        renderer.sh_8066_state.live_r_db = [6, 4, -2, 0, -2, 4, 0, 2, 4, 2, 8, 6];

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Sculpted musical spectrum across all 12 octave bands (25..16k Hz) with a crest peak
        // followed by a brief decay so staggered aqua-mint bars, coral crests, and floating
        // peak-hold caps are all clearly visible in 01/02/04/05.
        let mut phase_idx = 0usize;
        for frame_i in 0..32usize {
            let burst = if frame_i < 16 {
                1.0_f32
            } else if frame_i < 22 {
                0.78_f32
            } else {
                0.42_f32
            };
            let dip_band = if frame_i >= 18 { 0.34_f32 } else { 1.0_f32 };
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let tau = std::f32::consts::TAU;
                let env_l = (0.85 + 0.15 * (t * 3.1).sin()) * burst;
                let env_r = (0.82 + 0.18 * (t * 2.7 + 0.6).cos()) * burst;
                let l = (0.045 * (tau * 28.0 * t).sin()
                    + 0.095 * (tau * 44.0 * t).sin()
                    + 0.135 * (tau * 66.0 * t).sin()
                    + 0.070 * (tau * 105.0 * t).sin() * dip_band
                    + 0.042 * (tau * 165.0 * t).sin()
                    + 0.088 * (tau * 260.0 * t).sin() * dip_band
                    + 0.055 * (tau * 515.0 * t).sin()
                    + 0.098 * (tau * 1020.0 * t).sin()
                    + 0.036 * (tau * 2040.0 * t).sin() * dip_band
                    + 0.068 * (tau * 4080.0 * t).sin()
                    + 0.030 * (tau * 8120.0 * t).sin() * dip_band
                    + 0.018 * (tau * 15600.0 * t).sin())
                    * env_l;
                let r = (0.036 * (tau * 27.0 * t).sin()
                    + 0.078 * (tau * 42.0 * t).sin()
                    + 0.115 * (tau * 64.0 * t).sin()
                    + 0.062 * (tau * 102.0 * t).sin() * dip_band
                    + 0.036 * (tau * 162.0 * t).sin()
                    + 0.074 * (tau * 255.0 * t).sin() * dip_band
                    + 0.060 * (tau * 510.0 * t).sin()
                    + 0.082 * (tau * 1015.0 * t).sin()
                    + 0.042 * (tau * 2020.0 * t).sin() * dip_band
                    + 0.058 * (tau * 4050.0 * t).sin()
                    + 0.026 * (tau * 8080.0 * t).sin() * dip_band
                    + 0.015 * (tau * 15500.0 * t).sin())
                    * env_r;
                *f = [l.clamp(-0.96, 0.96), r.clamp(-0.96, 0.96)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..60 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("sh-8066 silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-5.8, -7.2)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.76 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::technics_sh_8066::TechnicsSh8066Layout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_sh_8066_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("sh-8066 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.technics_sh_8066_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "sh-8066 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "sh-8066 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 SH-8066 5K Faceplate: internal={:?} vfd={}x{} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        l5k.vfd_rect[2].round() as u32,
        l5k.vfd_rect[3].round() as u32,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_sh_8066_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_sh8066_decals_and_touchpad.png (1000x560 unscaled 1:1 from 5K)
    let mut crop_ctrl = vec![0u8; 1000 * 560 * 4];
    for y in 86..90 {
        for x in 0..1000 {
            let off = (y * 1000 + x) * 4;
            crop_ctrl[off] = 148;
            crop_ctrl[off + 1] = 108;
            crop_ctrl[off + 2] = 66;
            crop_ctrl[off + 3] = 255;
        }
    }
    for y in 0..86 {
        for &dx in &[260usize, 261, 262, 263, 656, 657, 658, 659] {
            let off = (y * 1000 + dx) * 4;
            crop_ctrl[off] = 148;
            crop_ctrl[off + 1] = 108;
            crop_ctrl[off + 2] = 66;
            crop_ctrl[off + 3] = 255;
        }
    }
    // Tile 1 (0..260): Technics silver badge
    let tx0 = (l5k.technics_decal_rect[0] + l5k.technics_decal_rect[2] * 0.5 - 130.0)
        .round()
        .clamp(0.0, 5120.0 - 260.0) as u32;
    let ty0 = (l5k.technics_decal_rect[1] + l5k.technics_decal_rect[3] * 0.5 - 43.0)
        .round()
        .clamp(0.0, 1440.0 - 86.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, tx0, ty0, 260, 86, &mut crop_ctrl, 1000, 560, 0, 0)?;

    // Tile 2 (264..656): SH-8066 model silkscreen
    let mx0 = (l5k.model_decal_rect[0] + l5k.model_decal_rect[2] * 0.5 - 196.0)
        .round()
        .clamp(0.0, 5120.0 - 392.0) as u32;
    let my0 = (l5k.model_decal_rect[1] + l5k.model_decal_rect[3] * 0.5 - 43.0)
        .round()
        .clamp(0.0, 1440.0 - 86.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, mx0, my0, 392, 86, &mut crop_ctrl, 1000, 560, 264, 0)?;

    // Tile 3 (660..1000): DIRECT TOUCH EQ · 8-MEMORY badge
    let bx0 = (l5k.touch_badge_rect[0] + l5k.touch_badge_rect[2] * 0.5 - 170.0)
        .round()
        .clamp(0.0, 5120.0 - 340.0) as u32;
    let by0 = (l5k.touch_badge_rect[1] + l5k.touch_badge_rect[3] * 0.5 - 43.0)
        .round()
        .clamp(0.0, 1440.0 - 86.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, bx0, by0, 340, 86, &mut crop_ctrl, 1000, 560, 660, 0)?;

    // Lower band (90..560): entire 12x13 Direct-Touch pad + MEMORY 1..8 & FLAT switches
    let px0 = (l5k.touch_pad_rect[0] + l5k.touch_pad_rect[2] * 0.5 - 500.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let py0 = (l5k.touch_pad_rect[1] - 8.0)
        .round()
        .clamp(0.0, 1440.0 - 470.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, px0, py0, 1000, 470, &mut crop_ctrl, 1000, 560, 0, 90)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_sh8066_decals_and_touchpad.png"),
        1000,
        560,
        &crop_ctrl,
    )?;

    // 4. 04_crop_1to1_5k_sh8066_vfd_detail.png (1000x560 unbroken 1:1 centered on VFD window)
    let mut crop_vfd = vec![0u8; 1000 * 560 * 4];
    let vx0 = (l5k.vfd_rect[0] + l5k.vfd_rect[2] * 0.5 - 500.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let vy0 = (l5k.vfd_rect[1] + l5k.vfd_rect[3] * 0.5 - 280.0)
        .round()
        .clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, vx0, vy0, 1000, 560, &mut crop_vfd, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_sh8066_vfd_detail.png"),
        1000,
        560,
        &crop_vfd,
    )?;

    // 2. 02_sh_8066_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    println!(
        "[PASS] 02 SH-8066 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_sh_8066_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_sh_8066_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
    )?;
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "sh-8066 5K bare active_preset_bytes {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "sh-8066 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 SH-8066 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB / {:.1} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.technics_sh_8066_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_sh_8066_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_sh_8066_silent_1080p.png (verify 0 lit aqua-mint spectrum bars across 12 bands + FULL RANGE)
    let (rgba_silent, tel_silent, ls) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    // Switch display to SpectrumOnly in silence so even dot-EQ dots don't false-positive our aqua check?
    // Actually keep eq_on=true to audit real default state, checking strictly for bright aqua/turquoise spectrum bar pixels!
    let vs_w = ls.vfd_rect[2].round() as u32;
    let vs_h = ls.vfd_rect[3].round() as u32;
    let gv_s = sonora_render::displays::vfd_sh_8066::VfdSh8066Geometry::compute(vs_w, vs_h, false);
    let mut silent_bar_px = 0usize;
    let gy0 = ls.vfd_rect[1].round() as usize + gv_s.grid_y0 as usize;
    let gy1 = gy0 + gv_s.grid_h as usize;
    for &(gx_rel, gw_rel) in &[
        (gv_s.grid_x0, gv_s.grid_w),
        (gv_s.full_x0, gv_s.full_w),
    ] {
        let x0 = ls.vfd_rect[0].round() as usize + gx_rel as usize;
        let x1 = x0 + gw_rel as usize;
        for y in gy0..gy1 {
            for x in x0..x1 {
                let off = (y * 1920 + x) * 4;
                let r = rgba_silent[off];
                let g = rgba_silent[off + 1];
                let b = rgba_silent[off + 2];
                // Lit Technics aqua-mint / turquoise bar pixel (strictly excludes amber dot-EQ dots)
                if g > 140 && b > 125 && g > r.saturating_add(45) {
                    silent_bar_px += 1;
                }
            }
        }
    }
    if silent_bar_px > 0 {
        return Err(format!(
            "sh-8066 silent audit: found {silent_bar_px} lit aqua-mint spectrum bar pixels inside VFD grids (expected 0)"
        ));
    }
    println!(
        "[PASS] 06 SH-8066 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB silent_bar_px=0",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_sh_8066_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] SH-8066 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K & 1080p Sansui SE-9 visual audit PNGs into `artifacts/se_9_audit/`.
pub fn render_se_9_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/se_9_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {}: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "sansui-se9-servo")
        .ok_or("missing sansui-se9-servo in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("Compu Target".to_string(), "Loudness".to_string(), 2.0 / 3.0),
        ("RTA Step".to_string(), "1 dB".to_string(), 0.0),
        ("Mesh Glow".to_string(), "1.00x".to_string(), (1.0 - 0.4) / 1.4),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::sansui_se_9::SansuiSe9Layout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_se_9_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.hovered_fp_fader = -1;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        // MEMORY 1 Hi-Fi Loudness Smile settled across all 16 motorized faders
        renderer.se_9_state = sonora_render::SansuiSe9State::default();
        renderer.se_9_state.channel_mode = sonora_render::Se9ChannelDisplayMode::StereoLR;
        renderer.se_9_state.eq_on = true;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Sculpted stereo signal across all 8 official Sansui SE-9 octave bands (80..10k Hz)
        // with clear L/R channel asymmetry and brief crest decay so electric blue-aqua bars,
        // frost-white peak-hold caps, and +10/+12 dB coral overload caps are all visible.
        let mut phase_idx = 0usize;
        for frame_i in 0..32usize {
            let burst = if frame_i < 16 {
                1.0_f32
            } else if frame_i < 22 {
                0.76_f32
            } else {
                0.46_f32
            };
            let dip_mid = if frame_i >= 18 { 0.36_f32 } else { 1.0_f32 };
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let tau = std::f32::consts::TAU;
                let l = (0.165 * (tau * 80.0 * t).sin()
                    + 0.140 * (tau * 160.0 * t).sin()
                    + 0.085 * (tau * 315.0 * t).sin() * dip_mid
                    + 0.125 * (tau * 630.0 * t).sin()
                    + 0.072 * (tau * 1250.0 * t).sin() * dip_mid
                    + 0.115 * (tau * 2500.0 * t).sin()
                    + 0.068 * (tau * 5000.0 * t).sin() * dip_mid
                    + 0.048 * (tau * 10000.0 * t).sin())
                    * burst;
                let r = (0.128 * (tau * 82.0 * t + 0.4).sin()
                    + 0.172 * (tau * 162.0 * t + 0.7).sin()
                    + 0.112 * (tau * 318.0 * t + 0.2).sin() * dip_mid
                    + 0.078 * (tau * 625.0 * t + 0.5).sin()
                    + 0.118 * (tau * 1245.0 * t + 0.3).sin() * dip_mid
                    + 0.076 * (tau * 2490.0 * t + 0.6).sin()
                    + 0.095 * (tau * 5020.0 * t + 0.8).sin() * dip_mid
                    + 0.036 * (tau * 9950.0 * t + 0.1).sin())
                    * burst;
                *f = [l.clamp(-0.96, 0.96), r.clamp(-0.96, 0.96)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..60 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("se-9 silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-4.6, -6.2)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.80 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::sansui_se_9::SansuiSe9Layout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_se_9_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("se-9 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.sansui_se_9_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "se-9 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "se-9 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 SE-9 5K Faceplate: internal={:?} vfd={}x{} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        l5k.vfd_rect[2].round() as u32,
        l5k.vfd_rect[3].round() as u32,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_se_9_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_se9_decals_and_faders.png (unbroken 1000x560 1:1 from 5K)
    let mut crop_df = vec![0u8; 1000 * 560 * 4];
    let dx0 = (l5k.deck_rect[0] - 2.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let dy0 = (l5k.deck_rect[1] - 1.0)
        .round()
        .clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, dx0, dy0, 1000, 560, &mut crop_df, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_se9_decals_and_faders.png"),
        1000,
        560,
        &crop_df,
    )?;

    // 4. 04_crop_1to1_5k_se9_vfd_and_console.png (unbroken 1000x560 1:1 centered on VFD + Console)
    let mut crop_vc = vec![0u8; 1000 * 560 * 4];
    let vc_cx = l5k.vfd_rect[0] + l5k.vfd_rect[2] * 0.5;
    let vc_cy = 0.5 * (l5k.vfd_rect[1] + (l5k.console_rect[1] + l5k.console_rect[3]));
    let vx0 = (vc_cx - 500.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let vy0 = (vc_cy - 280.0).round().clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, vx0, vy0, 1000, 560, &mut crop_vc, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_se9_vfd_and_console.png"),
        1000,
        560,
        &crop_vc,
    )?;

    // 2. 02_se_9_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    println!(
        "[PASS] 02 SE-9 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_se_9_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_se_9_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
    )?;
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "se-9 5K bare active_preset_bytes {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "se-9 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 SE-9 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB / {:.1} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.sansui_se_9_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_se_9_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_se_9_silent_1080p.png (verify 0 lit electric blue-aqua spectrum bars across 8 bands + LEVEL)
    let (rgba_silent, tel_silent, ls) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    let vs_w = ls.vfd_rect[2].round() as u32;
    let vs_h = ls.vfd_rect[3].round() as u32;
    let gv_s = sonora_render::displays::vfd_se_9::VfdSe9Geometry::compute(vs_w, vs_h, false);
    let mut silent_bar_px = 0usize;
    let gy0 = ls.vfd_rect[1].round() as usize + gv_s.grid_y0 as usize;
    let gy1 = gy0 + gv_s.grid_h as usize;
    for &(gx_rel, gw_rel) in &[
        (gv_s.grid_x0, gv_s.grid_w),
        (gv_s.level_x0, gv_s.level_w),
    ] {
        let x0 = ls.vfd_rect[0].round() as usize + gx_rel as usize;
        let x1 = x0 + gw_rel as usize;
        for y in gy0..gy1 {
            for x in x0..x1 {
                let off = (y * 1920 + x) * 4;
                let r = rgba_silent[off];
                let g = rgba_silent[off + 1];
                let b = rgba_silent[off + 2];
                // Lit Sansui electric blue-aqua / frost-white bar or peak cap pixel
                // (strictly excludes warm-amber EQ target markers where r > b).
                if (b > 145 && g > 130 && b > r.saturating_add(45))
                    || (r > 220 && g > 235 && b > 240)
                {
                    silent_bar_px += 1;
                }
            }
        }
    }
    if silent_bar_px > 0 {
        return Err(format!(
            "se-9 silent audit: found {silent_bar_px} lit electric blue-aqua spectrum/peak pixels inside VFD grids (expected 0)"
        ));
    }
    println!(
        "[PASS] 06 SE-9 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB silent_bar_px=0",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_se_9_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] SE-9 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K & 1080p Klark Teknik DN60 visual audit PNGs into `artifacts/klark_dn60_audit/`.
pub fn render_klark_dn60_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/klark_dn60_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {}: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "klark-dn60-rt60")
        .ok_or("missing klark-dn60-rt60 in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("Ballistics".to_string(), "2 Med".to_string(), 0.5),
        ("dB Scale".to_string(), "1 dB/div".to_string(), 0.0),
        ("Weighting".to_string(), "Flat".to_string(), 0.0),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::klark_dn60::KlarkDn60Layout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_dn60_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        renderer.klark_dn60_state = sonora_render::KlarkDn60State::default();
        renderer.klark_dn60_state.max_hold_on = true;

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Rich multi-band studio pink+harmonic program spanning 25 Hz .. 20 kHz so all 30 ISO
        // 1/3-octave columns, the 31st OVERALL column, and MAX HOLD caps illuminate dynamically.
        let freqs = sonora_render::faceplates::klark_dn60::DN60_ISO_FREQS_HZ;
        let mut phase_idx = 0usize;
        let mut rng_state: u32 = 0x51A0_D601;
        let mut pink_lp_l = 0.0_f32;
        let mut pink_lp_r = 0.0_f32;
        for frame_i in 0..34usize {
            let burst = if frame_i < 16 {
                0.88_f32
            } else if frame_i < 24 {
                0.68_f32
            } else {
                0.50_f32
            };
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let tau = std::f32::consts::TAU;
                // Deterministic pseudo-random pink-filtered floor + musical contour across 30 bands
                rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
                pink_lp_l += 0.14 * (n_raw - pink_lp_l);
                pink_lp_r += 0.14 * (-n_raw * 0.94 - pink_lp_r);
                let mut l = pink_lp_l * 0.055;
                let mut r = pink_lp_r * 0.055;
                for (bi, &hz) in freqs.iter().enumerate() {
                    if bi % 2 == 0 || bi == 1 || bi == 17 || bi == 25 || bi == 29 {
                        // Match -1.65 dB/oct against display HF tilt, plus gentle roll-off above 2 kHz
                        let tilt_comp = (800.0 / hz.max(40.0)).powf(0.28);
                        let hf_roll = if hz > 2000.0 {
                            (2000.0 / hz).powf(0.32)
                        } else {
                            1.0
                        };
                        let musical_body = 0.015 + 0.011 * ((bi as f32 * 0.52 + 0.4).sin().abs());
                        let crest = if bi % 5 == 0 && frame_i >= 16 { 0.42 } else { 1.0 };
                        let shape = musical_body * tilt_comp * hf_roll * crest;
                        let ph = bi as f32 * 0.37;
                        l += (tau * hz * t + ph).sin() * shape;
                        r += (tau * hz * t + ph + 0.28).sin() * shape * 0.94;
                    }
                }
                *f = [(l * burst).clamp(-0.96, 0.96), (r * burst).clamp(-0.96, 0.96)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..64 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("dn60 silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-5.2, -5.8)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.78 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::klark_dn60::KlarkDn60Layout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_dn60_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("dn60 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.klark_dn60_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "dn60 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "dn60 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 DN60 5K Faceplate: internal={:?} led={}x{} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        l5k.led_window_rect[2].round() as u32,
        l5k.led_window_rect[3].round() as u32,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_dn60_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_dn60_xlr_and_nameplate.png (unbroken 1000x560 1:1 from 5K)
    let mut crop_xlr = vec![0u8; 1000 * 560 * 4];
    let dx0 = (l5k.deck_rect[0] - 8.0)
        .round()
        .clamp(0.0, 5120.0 - 1000.0) as u32;
    let dy0 = (l5k.deck_rect[1] - 8.0)
        .round()
        .clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, dx0, dy0, 1000, 560, &mut crop_xlr, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_dn60_xlr_and_nameplate.png"),
        1000,
        560,
        &crop_xlr,
    )?;

    // 4. 04_crop_1to1_5k_dn60_leds_and_graticule.png (unbroken 1000x560 1:1 centered on LED matrix)
    let mut crop_leds = vec![0u8; 1000 * 560 * 4];
    let led_cx = l5k.led_window_rect[0] + l5k.led_window_rect[2] * 0.5;
    let deck_cy = l5k.deck_rect[1] + l5k.deck_rect[3] * 0.5;
    let vx0 = (led_cx - 500.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let vy0 = (deck_cy - 280.0).round().clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, vx0, vy0, 1000, 560, &mut crop_leds, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_dn60_leds_and_graticule.png"),
        1000,
        560,
        &crop_leds,
    )?;

    // 2. 02_dn60_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    println!(
        "[PASS] 02 DN60 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_dn60_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_dn60_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
    )?;
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "dn60 5K bare active_preset_bytes {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "dn60 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 DN60 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB / {:.1} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.klark_dn60_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_dn60_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_dn60_silent_1080p.png (verify 0 lit ruby/orange LEDs across all 30 ISO + 31st O/L columns)
    let (rgba_silent, tel_silent, ls) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    let vs_w = ls.led_window_rect[2].round() as u32;
    let vs_h = ls.led_window_rect[3].round() as u32;
    let gl_s = sonora_render::displays::led_klark_dn60::LedKlarkDn60Geometry::compute(vs_w, vs_h, false);
    let mut silent_led_px = 0usize;
    let gy0 = ls.led_window_rect[1].round() as usize + gl_s.grid_y0 as usize;
    let gy1 = gy0 + gl_s.grid_h as usize;
    for &(gx_rel, gw_rel) in &[
        (gl_s.grid_x0, gl_s.grid_w),
        (gl_s.overall_x0, gl_s.overall_w),
    ] {
        let x0 = ls.led_window_rect[0].round() as usize + gx_rel as usize;
        let x1 = x0 + gw_rel as usize;
        for y in gy0..gy1 {
            for x in x0..x1 {
                let off = (y * 1920 + x) * 4;
                let r = rgba_silent[off];
                let g = rgba_silent[off + 1];
                let b = rgba_silent[off + 2];
                // Unlit ruby LED die stays <= ~0.03 linear (sRGB R <= ~52).
                if r > 120 && r > g.saturating_add(45) && r > b.saturating_add(45) {
                    silent_led_px += 1;
                }
            }
        }
    }
    if silent_led_px > 0 {
        return Err(format!(
            "dn60 silent audit: found {silent_led_px} lit ruby/orange LED pixels inside 31-column matrix (expected 0)"
        ));
    }
    println!(
        "[PASS] 06 DN60 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB silent_led_px=0",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_dn60_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] Klark Teknik DN60 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K (`5120x1440`) & 1080p visual audit PNGs for `car-pioneer-p99rs`
/// (`Pioneer DEX-P99RS`) into `artifacts/pioneer_p99rs_audit/`.
pub fn render_pioneer_p99rs_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/pioneer_p99rs_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-pioneer-p99rs")
        .ok_or("missing car-pioneer-p99rs in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("OEL Mode".to_string(), "31-Band RTA".to_string(), 0.0),
        ("4-Way X-Over".to_string(), "4-Way LR24".to_string(), 1.0),
        ("OEL Core".to_string(), "0.42".to_string(), 0.42),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::pioneer_p99rs::PioneerP99RsLayout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_p99rs_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        renderer.pioneer_p99rs_state = sonora_render::PioneerP99RsState::default();

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Rich multi-band competition car-audio stereo mix exciting all 31 bands,
        // peak-hold caps, and crisp stereo ribbon oscilloscope separation.
        let freqs = sonora_render::faceplates::pioneer_p99rs::P99RS_ISO_31_FREQS_HZ;
        let mut phase_idx = 0usize;
        let mut rng_state: u32 = 0x99A5_C0DE;
        let mut lp_l = 0.0_f32;
        let mut lp_r = 0.0_f32;
        for frame_i in 0..34usize {
            let env = if frame_i < 16 {
                0.92_f32
            } else if frame_i < 24 {
                0.70_f32
            } else {
                0.56_f32
            };
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let tau = std::f32::consts::TAU;
                rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
                lp_l += 0.14 * (n_raw - lp_l);
                lp_r += 0.14 * (-n_raw * 0.92 - lp_r);
                let mut l = lp_l * 0.055;
                let mut r = lp_r * 0.055;
                for (bi, &hz) in freqs.iter().enumerate() {
                    if bi % 2 == 0 || bi == 1 || bi == 19 || bi == 25 || bi == 29 {
                        let tilt = (750.0 / hz.max(32.0)).powf(0.24);
                        let hf_roll = if hz > 3000.0 {
                            (3000.0 / hz).powf(0.28)
                        } else {
                            1.0
                        };
                        let contour = 0.017 + 0.012 * ((bi as f32 * 0.49 + 0.5).sin().abs());
                        let crest = if bi % 5 == 0 && frame_i >= 16 { 0.45 } else { 1.0 };
                        let shape = contour * tilt * hf_roll * crest;
                        let ph = bi as f32 * 0.41;
                        l += (tau * hz * t + ph).sin() * shape;
                        r += (tau * hz * t + ph + 0.65).sin() * shape * 0.92;
                    }
                }
                // Crisp musical stereo lead for ribbon oscilloscope clarity
                l += 0.24 * (tau * 180.0 * t).sin() + 0.16 * (tau * 540.0 * t).sin();
                r += 0.22 * (tau * 180.0 * t + 0.72).sin() + 0.18 * (tau * 720.0 * t + 1.05).sin();
                *f = [(l * env).clamp(-0.96, 0.96), (r * env).clamp(-0.96, 0.96)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..64 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("p99rs silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-4.6, -5.1)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.80 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::pioneer_p99rs::PioneerP99RsLayout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_p99rs_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("p99rs 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.pioneer_p99rs_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "p99rs 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "p99rs 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 P99RS 5K Faceplate: internal={:?} oel={}x{} silk={got_silk_5k:?} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        l5k.oel_rect[2].round() as u32,
        l5k.oel_rect[3].round() as u32,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_p99rs_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_p99rs_knob_and_decals.png (unscaled 1:1 split crop: left + right ears/knobs/decals)
    let mut crop_kd = vec![0u8; 1000 * 560 * 4];
    for y in 0..560usize {
        for x in 498..502usize {
            let off = (y * 1000 + x) * 4;
            crop_kd[off] = 178;
            crop_kd[off + 1] = 104;
            crop_kd[off + 2] = 62;
            crop_kd[off + 3] = 255;
        }
    }
    let dy0 = (l5k.deck_rect[1] - 8.0)
        .round()
        .clamp(0.0, 1440.0 - 560.0) as u32;
    let lx0 = (l5k.deck_rect[0] - 10.0)
        .round()
        .clamp(0.0, 5120.0 - 498.0) as u32;
    let rx0 = (l5k.deck_rect[0] + l5k.deck_rect[2] + 10.0 - 498.0)
        .round()
        .clamp(0.0, 5120.0 - 498.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, lx0, dy0, 498, 560, &mut crop_kd, 1000, 560, 0, 0)?;
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx0, dy0, 498, 560, &mut crop_kd, 1000, 560, 502, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_p99rs_knob_and_decals.png"),
        1000,
        560,
        &crop_kd,
    )?;

    // 4. 04_crop_1to1_5k_p99rs_oel_detail.png (unbroken 1000x560 1:1 centered on OEL display)
    let mut crop_oel = vec![0u8; 1000 * 560 * 4];
    let oel_cx = l5k.oel_rect[0] + l5k.oel_rect[2] * 0.5;
    let deck_cy = l5k.deck_rect[1] + l5k.deck_rect[3] * 0.5;
    let ox0 = (oel_cx - 500.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let oy0 = (deck_cy - 280.0).round().clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, ox0, oy0, 1000, 560, &mut crop_oel, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_p99rs_oel_detail.png"),
        1000,
        560,
        &crop_oel,
    )?;

    // 2. 02_p99rs_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    println!(
        "[PASS] 02 P99RS 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_p99rs_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_p99rs_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
    )?;
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "p99rs 5K bare active_preset_bytes {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "p99rs 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 P99RS 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB / {:.1} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.pioneer_p99rs_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_p99rs_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_p99rs_silent_1080p.png (verify 0 lit white/sapphire OEL spectrum/peak/ribbon pixels)
    let (rgba_silent, tel_silent, ls) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    // Turn off crossover overlay strictly in a second silent check? No — verify the
    // default silent frame has 0 lit pure-white bar/peak or bright ice-sapphire ribbon pixels.
    let vs_w = ls.oel_rect[2].round() as u32;
    let vs_h = ls.oel_rect[3].round() as u32;
    let go_s = sonora_render::displays::oel_pioneer_p99rs::OelPioneerP99RsGeometry::compute(
        vs_w, vs_h, false,
    );
    let mut silent_oel_px = 0usize;
    let gy0 = ls.oel_rect[1].round() as usize + go_s.plot_y0 as usize + 1;
    let gy1 = ls.oel_rect[1].round() as usize + go_s.plot_y0 as usize + go_s.plot_h as usize - 1;
    let gx0 = ls.oel_rect[0].round() as usize + go_s.plot_x0 as usize;
    let gx1 = gx0 + go_s.plot_w as usize;
    for y in gy0..gy1 {
        for x in gx0..gx1 {
            let off = (y * 1920 + x) * 4;
            let r = rgba_silent[off];
            let g = rgba_silent[off + 1];
            let b = rgba_silent[off + 2];
            // Lit diamond-white bar / peak cap (r,g,b > 175) or ice-sapphire ribbon scope (b > 170 && b > r + 40)
            if r > 175 && g > 185 && b > 195 {
                silent_oel_px += 1;
            }
            if b > 170 && b > r.saturating_add(40) && g > 110 {
                silent_oel_px += 1;
            }
        }
    }
    if silent_oel_px > 0 {
        return Err(format!(
            "p99rs silent audit: found {silent_oel_px} lit white/sapphire bar, peak, or ribbon pixels inside OEL plot (expected 0)"
        ));
    }
    println!(
        "[PASS] 06 P99RS 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB silent_oel_px=0",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_p99rs_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] Pioneer DEX-P99RS 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

/// Renders the 6 mandatory 5K (`5120x1440`) & 1080p visual audit PNGs for `car-alpine-cda9887`
/// (`Alpine CDA-9887 BioLite`) into `artifacts/alpine_cda9887_audit/`.
pub fn render_alpine_cda9887_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/alpine_cda9887_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-alpine-cda9887")
        .ok_or("missing car-alpine-cda9887 in PRESET_CATALOG")?;
    let preset = &PRESET_CATALOG[preset_idx];

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);

    let max_tex_dim = renderer.device.limits().max_texture_dimension_2d;
    if max_tex_dim < 8192 {
        return Err(format!(
            "device max_texture_dimension_2d ({max_tex_dim}) < 8192"
        ));
    }

    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mock_sources = vec![
        "System Audio (Windows Default Output)".to_string(),
        "[Loopback] Speakers (Realtek Audio)".to_string(),
        "[Loopback] Headphones (DAC USB-C)".to_string(),
    ];
    let mock_params = vec![
        ("BioLite View".to_string(), "24-Band + Cabin".to_string(), 0.0),
        ("Illumination".to_string(), "Emerald + Blue".to_string(), 1.0 / 3.0),
        ("OLED Core".to_string(), "0.45".to_string(), 0.45),
    ];

    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

    let render_case = |renderer: &mut SonoraRenderer,
                           ui: &mut StudioUiOverlay,
                           w: u32,
                           h: u32,
                           dpi: f32,
                           mode: PresentationMode,
                           show_dock: bool,
                           tune_open: bool,
                           silent_case: bool|
     -> Result<
        (
            Vec<u8>,
            sonora_render::FrameTelemetry,
            sonora_render::faceplates::alpine_cda_9887::AlpineCda9887Layout,
        ),
        String,
    > {
        let eff_mode = preset.effective_presentation_mode(mode);
        let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("audit_cda9887_warmup_target"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: renderer.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.unload_preset();
        renderer.presentation_mode = eff_mode;
        let bar_op = if show_dock { 1.0 } else { 0.0 };
        let top_inset = sonora_ui::dock_faceplate_offset_px(dpi, bar_op);
        renderer.top_bar_inset_px = top_inset;
        renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
        renderer.hovered_fp_knob = -1;
        renderer.hovered_fp_btn = -1;
        renderer.set_backdrop_blur_active(show_dock || tune_open);
        renderer.load_preset(preset)?;
        renderer.alpine_cda9887_state = sonora_render::AlpineCda9887State::default();

        let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
        let mut stereo_buf = vec![[0.0_f32; 2]; 800];
        let silence_buf = vec![[0.0_f32; 2]; 800];
        let mut snap = rx.read().clone();

        // Rich multi-band stereo car-audio signal exciting all 24 BioLite RTA bands,
        // peak-hold caps, and all 5 cabin speakers (FL, FR, RL, RR, SUB) wavefront arcs.
        let freqs = sonora_render::faceplates::alpine_cda_9887::CDA9887_BIOLITE_24_FREQS_HZ;
        let mut phase_idx = 0usize;
        let mut rng_state: u32 = 0xCDA9_8870;
        let mut lp_l = 0.0_f32;
        let mut lp_r = 0.0_f32;
        for frame_i in 0..34usize {
            let env = if frame_i < 16 {
                0.94_f32
            } else if frame_i < 24 {
                0.72_f32
            } else {
                0.58_f32
            };
            for f in &mut stereo_buf {
                let t = phase_idx as f32 / SAMPLE_RATE as f32;
                let tau = std::f32::consts::TAU;
                rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
                lp_l += 0.14 * (n_raw - lp_l);
                lp_r += 0.14 * (-n_raw * 0.90 - lp_r);
                let mut l = lp_l * 0.06;
                let mut r = lp_r * 0.06;
                for (bi, &hz) in freqs.iter().enumerate() {
                    let tilt = (680.0 / hz.max(32.0)).powf(0.24);
                    let hf_roll = if hz > 3200.0 {
                        (3200.0 / hz).powf(0.26)
                    } else {
                        1.0
                    };
                    let contour = 0.018 + 0.014 * ((bi as f32 * 0.53 + 0.4).sin().abs());
                    let crest = if bi % 4 == 0 && frame_i >= 16 { 0.42 } else { 1.0 };
                    let shape = contour * tilt * hf_roll * crest;
                    let ph = bi as f32 * 0.37;
                    l += (tau * hz * t + ph).sin() * shape;
                    r += (tau * hz * t + ph + 0.58).sin() * shape * 0.94;
                }
                l += 0.28 * (tau * 62.0 * t).sin() + 0.18 * (tau * 220.0 * t).sin();
                r += 0.26 * (tau * 62.0 * t + 0.45).sin() + 0.16 * (tau * 330.0 * t + 0.85).sin();
                *f = [(l * env).clamp(-0.96, 0.96), (r * env).clamp(-0.96, 0.96)];
                phase_idx += 1;
            }
            analyzer.process_stereo_frames(&stereo_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
        }

        if silent_case {
            for _ in 0..64 {
                analyzer.process_stereo_frames(&silence_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, w, h, &cam, &snap, |_, _, _, _, _, _| {});
            }
            let max_res = max_snapshot_silence_residue(&snap);
            if max_res >= 1.0e-4 {
                return Err(format!("cda9887 silent audit: snap residue {max_res:.6} >= 1e-4"));
            }
        }

        let (dbfs_l, dbfs_r): (f32, f32) = if silent_case {
            (-120.0, -120.0)
        } else {
            (-4.2, -4.9)
        };
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: preset_idx,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: eff_mode,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            top_bar_pinned: show_dock,
            dpi_scale: dpi,
            audio_device_label: "System Loopback".into(),
            audio_sources: mock_sources.clone(),
            audio_active_source_idx: 0,
            audio_live_dbfs: dbfs_l.max(dbfs_r),
            audio_live_dbfs_l: dbfs_l,
            audio_live_dbfs_r: dbfs_r,
            audio_live_level_01: if silent_case { 0.0 } else { 0.82 },
            audio_stream_active: !silent_case,
            tuning_open: tune_open,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            bar_opacity: bar_op,
            dsp_bypass: true,
            tuning_params: mock_params.clone(),
            ..StudioUiState::default()
        };

        let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
            w,
            h,
            &cam,
            &snap,
            |dev, q, enc, view, bd, uw, uh| {
                if show_dock {
                    ui.render_with_backdrop(dev, q, enc, view, bd, uw, uh, &ui_state, &snap);
                }
            },
        )?;
        let layout = sonora_render::faceplates::alpine_cda_9887::AlpineCda9887Layout::compute(
            w,
            h,
            top_inset,
            eff_mode,
        );
        Ok((rgba, tel, layout))
    };

    // 1. 01_cda9887_faceplate_5k_5120x1440.png
    let (rgba_5k, tel_5k, l5k) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    if tel_5k.internal_res != (5120, 1440) || tel_5k.output_res != (5120, 1440) {
        return Err(format!("cda9887 5K res mismatch: {:?}", tel_5k.internal_res));
    }
    let exp_deck_5k = (l5k.deck_rect[2].round() as u32, l5k.deck_rect[3].round() as u32);
    let got_silk_5k = renderer.alpine_cda9887_fp.silk_dimensions();
    if got_silk_5k != exp_deck_5k {
        return Err(format!(
            "cda9887 5K silk dimensions mismatch: got={got_silk_5k:?} exp={exp_deck_5k:?}"
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "cda9887 5K resident VRAM {} > {}",
            tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 01 CDA-9887 5K Faceplate: internal={:?} silk={got_silk_5k:?} biolite={}x{} vram={:.1} MB / {:.1} MB",
        tel_5k.internal_res,
        l5k.biolite_rect[2].round() as u32,
        l5k.biolite_rect[3].round() as u32,
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_cda9887_faceplate_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_5k,
    )?;

    // 3. 03_crop_1to1_5k_cda9887_chicklets_and_knob.png (1000x560 unscaled 1:1 from 5K)
    // Covers /////ALPINE 5-stripe badge, left satin-silver pod, 2x2 emerald chicklet quad, and pop-out rotary encoder!
    let mut crop_left = vec![0u8; 1000 * 560 * 4];
    let lx0 = (l5k.deck_rect[0] - 12.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let ly0 = (l5k.deck_rect[1] - 8.0).round().clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, lx0, ly0, 1000, 560, &mut crop_left, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_crop_1to1_5k_cda9887_chicklets_and_knob.png"),
        1000,
        560,
        &crop_left,
    )?;

    // 4. 04_crop_1to1_5k_cda9887_biolite_and_cabin.png (1000x560 unscaled 1:1 from 5K)
    // Covers CDA-9887 decal, 24-band BioLite RTA, top-down 4-seat cabin wavefronts, and lower 1..6 preset keys!
    let mut crop_bio = vec![0u8; 1000 * 560 * 4];
    let bx0 = (l5k.biolite_bezel_rect[0] - 14.0).round().clamp(0.0, 5120.0 - 1000.0) as u32;
    let by0 = (l5k.deck_rect[1] - 8.0).round().clamp(0.0, 1440.0 - 560.0) as u32;
    copy_crop_1to1(&rgba_5k, 5120, 1440, bx0, by0, 1000, 560, &mut crop_bio, 1000, 560, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_crop_1to1_5k_cda9887_biolite_and_cabin.png"),
        1000,
        560,
        &crop_bio,
    )?;

    // 2. 02_cda9887_faceplate_1080p_with_tune.png
    let (rgba_1080_tune, tel_1080_tune, _) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    println!(
        "[PASS] 02 CDA-9887 1080p + Tune popover: internal={:?} vram={:.1} MB",
        tel_1080_tune.internal_res,
        tel_1080_tune.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_cda9887_faceplate_1080p_with_tune.png"),
        1920,
        1080,
        &rgba_1080_tune,
    )?;

    // 5. 05_cda9887_bare_5k_5120x1440.png
    let (rgba_bare, tel_bare, _) = render_case(
        &mut renderer,
        &mut ui,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        false,
        false,
        false,
    )?;
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!(
            "cda9887 5K bare active_preset_bytes {} > {}",
            renderer.vram.active_preset_bytes, MAX_PRESET_VRAM_BYTES
        ));
    }
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "cda9887 5K bare resident VRAM {} > {}",
            tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    println!(
        "[PASS] 05 CDA-9887 5K BareSpectrum: internal={:?} silk={:?} active_vram={:.2} MB / {:.1} MB total_vram={:.1} MB / {:.1} MB",
        tel_bare.internal_res,
        renderer.alpine_cda9887_fp.silk_dimensions(),
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_bare.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("05_cda9887_bare_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_bare,
    )?;

    // 6. 06_cda9887_silent_1080p.png (verify 0 lit BioLite white bars/peaks & 0 bright emerald wavefront rings)
    let (rgba_silent, tel_silent, ls) = render_case(
        &mut renderer,
        &mut ui,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    let vs_w = ls.biolite_rect[2].round() as u32;
    let vs_h = ls.biolite_rect[3].round() as u32;
    let gs = sonora_render::displays::biolite_alpine_cda9887::BioliteAlpineCda9887Geometry::compute(
        vs_w, vs_h, false,
    );
    let mut silent_bar_px = 0usize;
    let gy0 = ls.biolite_rect[1].round() as usize + gs.plot_y0 as usize + 1;
    let gy1 = ls.biolite_rect[1].round() as usize + gs.plot_y0 as usize + gs.plot_h as usize - 1;
    let gx0 = ls.biolite_rect[0].round() as usize + gs.rta_x0_mode0 as usize;
    let gx1 = gx0 + gs.rta_w_mode0 as usize;
    for y in gy0..gy1 {
        for x in gx0..gx1 {
            let off = (y * 1920 + x) * 4;
            let r = rgba_silent[off];
            let g = rgba_silent[off + 1];
            let b = rgba_silent[off + 2];
            // Lit diamond-white BioLite bar / peak cap
            if r > 185 && g > 198 && b > 208 {
                silent_bar_px += 1;
            }
        }
    }
    if silent_bar_px > 0 {
        return Err(format!(
            "cda9887 silent audit: found {silent_bar_px} lit white BioLite RTA bar/peak pixels (expected 0)"
        ));
    }
    // Check cabin zone outside the tiny driver crosshair reticle for zero bright emerald wavefront rings
    let cab_x0 = ls.biolite_rect[0].round() as f32 + gs.cabin_x0 as f32;
    let cab_w = gs.cabin_w as f32;
    let cab_cx = cab_x0 + cab_w * 0.5;
    let cab_cy = ls.biolite_rect[1].round() as f32 + gs.plot_y0 as f32 + gs.plot_h as f32 * 0.49;
    let cw_car = (cab_w * 0.58).min(gs.plot_h as f32 * 0.64);
    let ch_car = (gs.plot_h as f32 * 0.80).min(cab_w * 0.82);
    let listen_x = cab_cx - cw_car * 0.20;
    let listen_y = cab_cy - ch_car * 0.08;
    let mut silent_wf_px = 0usize;
    for y in gy0..gy1 {
        for x in (cab_x0.round() as usize)..((cab_x0 + cab_w).round() as usize) {
            if ((x as f32 - listen_x).abs() < cw_car * 0.11)
                && ((y as f32 - listen_y).abs() < cw_car * 0.11)
            {
                continue;
            }
            let off = (y * 1920 + x) * 4;
            let r = rgba_silent[off];
            let g = rgba_silent[off + 1];
            let b = rgba_silent[off + 2];
            if g > 140 && g > r.saturating_add(55) && g > b.saturating_add(25) {
                silent_wf_px += 1;
            }
        }
    }
    if silent_wf_px > 0 {
        return Err(format!(
            "cda9887 silent audit: found {silent_wf_px} lit emerald wavefront pixels in cabin diagram (expected 0)"
        ));
    }
    println!(
        "[PASS] 06 CDA-9887 1080p Silent Zero-Stop: internal={:?} vram={:.1} MB silent_bar_px=0 silent_wf_px=0",
        tel_silent.internal_res,
        tel_silent.resident_vram_bytes as f64 / (1024.0 * 1024.0),
    );
    SonoraRenderer::save_rgba_png(
        &out_dir.join("06_cda9887_silent_1080p.png"),
        1920,
        1080,
        &rgba_silent,
    )?;

    println!(
        "[PASS] Alpine CDA-9887 6x audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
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
