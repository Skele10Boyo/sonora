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

use glam::{Quat, Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{
    freq_to_cqt_bin, select_safe_physical_output, validate_output_sink_interlock, AudioAnalyzer,
    AudioEndpointInfo, DspChain, EndpointDirection, EqBandCommand, PathologicalRegime,
    ReferenceMasteringSynthesizer, SynthSignalMode, WavIrLoader,
};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BiquadFilterType, DspChainState, EqChannel, EqOverlayMode,
    GlobalCommand, KeyEvent, SoundfieldVenue, TripodOrbitCamera, DEFAULT_PARAMETRIC_5_FREQS_HZ,
    SEQ_7_TO_ISO_10_IDX, SOURCE_DIRECT_LABEL,
};
use sonora_presets::{
    find_preset_by_id, F3_DIAGNOSTIC_CAR_PRESET, F3_DIAGNOSTIC_ES_PRESET, F3_DIAGNOSTIC_PRESET,
    PRESET_CATALOG, WAVE01_SONY_IDS, WAVE02_SPECTRUM_IDS, WAVE03_CAR_IDS, WAVE04_CAR_IDS,
    WAVE05_CAR_IDS, WAVE06_CAR_IDS, WAVE07_CAR_IDS, WAVE08_AUTOMOTIVE_IDS, WAVE09_MASTERING_IDS,
    WAVE10_MASTERING_IDS,
};
use sonora_render::{
    ray_intersect_controls, verify_ieee754_hdr_sanitize_gpu, AudioTexturePacker, ControlAction,
    FrameCapMode, HeadlessRenderContext, QualityProfile, SonoraRenderer, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{compute_studio_layout, StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;
pub const MAX_GLB_DISK_BYTES: u64 = 6 * 1024 * 1024;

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

    // 1. Validate shared base assets budget (< 40 MB, excluding assets/models/) and per-GLB limits
    let assets_dir = Path::new("assets");
    let shared_bytes = shared_assets_size_bytes(assets_dir)?;
    let shared_mb = shared_bytes as f64 / (1024.0 * 1024.0);
    if shared_mb >= 40.0 {
        return Err(format!(
            "shared base assets/ (excl. models/) size {shared_mb:.2} MB exceeds 40.00 MB budget"
        ));
    }

    let diag_presets = [
        &F3_DIAGNOSTIC_PRESET,
        &F3_DIAGNOSTIC_ES_PRESET,
        &F3_DIAGNOSTIC_CAR_PRESET,
    ];
    for p in diag_presets {
        let glb_str = p.glb_path.ok_or("diagnostic preset missing glb_path")?;
        let glb_path = Path::new(glb_str);
        let file_bytes = std::fs::metadata(glb_path)
            .map_err(|e| format!("metadata {glb_str}: {e}"))?
            .len();
        if file_bytes > MAX_GLB_DISK_BYTES {
            return Err(format!(
                "{glb_str} size {:.2} MB exceeds 6.00 MB ceiling",
                file_bytes as f64 / (1024.0 * 1024.0)
            ));
        }
        let tris = glb_triangle_count(glb_path)?;
        if !(6_000..=22_000).contains(&tris) {
            return Err(format!("{glb_str} triangle count {tris} outside [6000, 22000]"));
        }
        println!(
            "[PASS] F3 Diag Asset: {glb_str} ({tris} tris, {:.2} MB <= 6.00 MB)",
            file_bytes as f64 / (1024.0 * 1024.0)
        );
    }
    for p in PRESET_CATALOG {
        let glb_str = p.glb_path.ok_or("preset missing glb_path")?;
        let glb_path = Path::new(glb_str);
        let file_bytes = std::fs::metadata(glb_path)
            .map_err(|e| format!("metadata {glb_str}: {e}"))?
            .len();
        if file_bytes > MAX_GLB_DISK_BYTES {
            return Err(format!(
                "{glb_str} size {:.2} MB exceeds 6.00 MB ceiling",
                file_bytes as f64 / (1024.0 * 1024.0)
            ));
        }
        let tris = glb_triangle_count(glb_path)?;
        if tris == 0 || tris > 22_000 {
            return Err(format!("{glb_str} triangle count {tris} outside [1, 22000]"));
        }
    }
    println!("[PASS] F3 Shared Asset Budget: assets/ (excl. models/) = {shared_mb:.2} MB (< 40.00 MB), all GLBs <= 6.00 MB");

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
    if QualityProfile::NominalDesktop.internal_render_resolution(5120, 1440) != (3620, 1018) {
        return Err("NominalDesktop 5K internal render scale cap mismatch".into());
    }
    println!("[PASS] F3 Quality Defaults: NominalDesktop, 1x MSAA, Fifo 60Hz, 5K -> 3620x1018");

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

    // 4. Verify active-only VRAM residency across preset switches (<= 35 MB active preset)
    let diag = &F3_DIAGNOSTIC_PRESET;
    let car = &F3_DIAGNOSTIC_CAR_PRESET;

    let diag_glb = Path::new(diag.glb_path.ok_or("f3-diagnostic-pbr missing glb_path")?);
    let car_glb = Path::new(car.glb_path.ok_or("car-pioneer-oel-p99 missing glb_path")?);

    renderer.load_preset_glb(diag_glb, diag.display_kind)?;
    let vram_diag = renderer.vram.total_bytes();
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err("F3 diagnostic active VRAM > 35.00 MB".into());
    }
    renderer.load_preset_glb(car_glb, car.display_kind)?;
    let vram_car = renderer.vram.total_bytes();
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err("F3 car active VRAM > 35.00 MB".into());
    }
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

    // 7. Render headless 5120x1440 (NominalDesktop caps internal scene by QHD pixel area -> 3620x1018)
    ui_state.draw_calls = tel_1080.draw_calls;
    ui_state.frame_ms = tel_1080.frame_ms;
    ui_state.fps = tel_1080.fps;
    let (rgba_5k, tel_5k) =
        renderer.render_offscreen_rgba(5120, 1440, &camera, &snap, |dev, q, enc, view, w, h| {
            ui.render(dev, q, enc, view, w, h, &ui_state, &snap);
        })?;
    if tel_5k.internal_res != (3620, 1018) || tel_5k.output_res != (5120, 1440) {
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

fn assert_glb_ccw_outward(path: &Path) -> Result<(), String> {
    let (doc, buffers, _images) =
        gltf::import(path).map_err(|e| format!("gltf::import {} failed: {e}", path.display()))?;
    for mesh in doc.meshes() {
        for prim in mesh.primitives() {
            let reader = prim.reader(|b| Some(&buffers[b.index()]));
            let positions: Vec<[f32; 3]> = reader
                .read_positions()
                .ok_or_else(|| format!("{}: missing POSITION", path.display()))?
                .collect();
            let normals: Vec<[f32; 3]> = reader
                .read_normals()
                .ok_or_else(|| format!("{}: missing NORMAL", path.display()))?
                .collect();
            let indices: Vec<u32> = reader
                .read_indices()
                .ok_or_else(|| format!("{}: missing indices", path.display()))?
                .into_u32()
                .collect();

            for p in &positions {
                if !p.iter().all(|v| v.is_finite()) {
                    return Err(format!("{}: non-finite vertex position", path.display()));
                }
            }
            for n in &normals {
                if !n.iter().all(|v| v.is_finite()) {
                    return Err(format!("{}: non-finite vertex normal", path.display()));
                }
            }

            let mut bad = 0usize;
            for tri in indices.chunks_exact(3) {
                let p0 = Vec3::from(positions[tri[0] as usize]);
                let p1 = Vec3::from(positions[tri[1] as usize]);
                let p2 = Vec3::from(positions[tri[2] as usize]);
                let fn_v = (p1 - p0).cross(p2 - p0);
                if fn_v.length_squared() <= 1.0e-18 {
                    continue;
                }
                let n_sum = Vec3::from(normals[tri[0] as usize])
                    + Vec3::from(normals[tri[1] as usize])
                    + Vec3::from(normals[tri[2] as usize]);
                if fn_v.dot(n_sum) <= 0.0 {
                    bad += 1;
                }
            }
            if bad > 0 {
                return Err(format!(
                    "{} mesh {:?}: {} triangles have inward/CW winding",
                    path.display(),
                    mesh.name(),
                    bad
                ));
            }
        }
    }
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

fn project_world_to_px(cam: &TripodOrbitCamera, p: Vec3, w: f32, h: f32) -> (f32, f32) {
    let clip = cam.view_proj_matrix(w / h) * Vec4::new(p.x, p.y, p.z, 1.0);
    let ndc = clip.truncate() / clip.w;
    ((ndc.x * 0.5 + 0.5) * w, (0.5 - ndc.y * 0.5) * h)
}

pub fn run_stage_f4_verification_gate(soak: bool, snapshots: bool) -> Result<(), String> {
    let total_start = Instant::now();

    // 0. Check aspect-fair QHD pixel-area cap math explicitly
    if QualityProfile::NominalDesktop.internal_render_resolution(1920, 1080) != (1920, 1080)
        || QualityProfile::NominalDesktop.internal_render_resolution(2560, 1440) != (2560, 1440)
        || QualityProfile::NominalDesktop.internal_render_resolution(5120, 1440) != (3620, 1018)
    {
        return Err("NominalDesktop aspect-fair QHD pixel-area cap failed".into());
    }
    println!("[PASS] F4 Pixel-Area Cap: 1080p=1:1, QHD=1:1, 5120x1440->3620x1018");

    // 1. Prepare headless renderer & ReferenceMasteringSynthesizer audio stream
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
    let mut audio_buf = vec![[0.0_f32; 2]; 36_000]; // 0.75s warmup for rich BS.1770-4 ST/INT/LRA
    synth.fill_stereo(&mut audio_buf);
    analyzer.process_stereo_frames(&audio_buf);
    let mut snap = rx.read().clone();
    let mut step_buf = vec![[0.0_f32; 2]; 1024];

    // 2. Gate A: All active PRESET_CATALOG presets hard budgets, <= 6 MB GLB disk & outward CCW normals
    if PRESET_CATALOG.len() < 90 {
        return Err(format!(
            "expected at least 90 active presets in PRESET_CATALOG, found {}",
            PRESET_CATALOG.len()
        ));
    }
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

    for preset in PRESET_CATALOG {
        let id = preset.id;
        let glb = Path::new(preset.glb_path.ok_or("preset missing glb_path")?);
        let file_bytes = std::fs::metadata(glb)
            .map_err(|e| format!("metadata {}: {e}", glb.display()))?
            .len();
        if file_bytes > MAX_GLB_DISK_BYTES {
            return Err(format!(
                "{id}: .glb size {:.2} MB > 6.00 MB ceiling",
                file_bytes as f64 / (1024.0 * 1024.0)
            ));
        }
        assert_glb_ccw_outward(glb)?;

        renderer.load_preset(preset)?;
        let active_vram = renderer.vram.active_preset_bytes;
        if active_vram > MAX_PRESET_VRAM_BYTES {
            return Err(format!(
                "{id}: active preset VRAM {:.2} MB > 35.00 MB",
                active_vram as f64 / (1024.0 * 1024.0)
            ));
        }

        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        let tel = renderer.render_to_view(&dummy_view, 1920, 1080, &cam, &snap, |_, _, _, _, _, _| {});
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());

        let (tri_limit, dc_limit) = if id == "cin3d-wangan-cockpit" {
            (18_000_u32, 12_u32)
        } else {
            (22_000_u32, 15_u32)
        };
        if tel.triangles == 0 || tel.triangles > tri_limit {
            return Err(format!(
                "{id}: triangles={} exceeded budget (<={tri_limit})",
                tel.triangles
            ));
        }
        if tel.draw_calls == 0 || tel.draw_calls > dc_limit {
            return Err(format!(
                "{id}: draw_calls={} exceeded budget (<={dc_limit})",
                tel.draw_calls
            ));
        }
        if tel.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
            return Err(format!(
                "{id}: total resident VRAM {} > 250 MB",
                tel.resident_vram_bytes
            ));
        }
        println!(
            "[PASS] Budget [{id}]: tris={} (<={tri_limit}), dc={} (<={dc_limit}), glb={:.2} MB (<=6.00 MB), preset_vram={:.2} MB (<=35.00 MB), CCW=OK",
            tel.triangles,
            tel.draw_calls,
            file_bytes as f64 / (1024.0 * 1024.0),
            active_vram as f64 / (1024.0 * 1024.0)
        );
    }
    suites::wave11::verify_catalog_uv_and_tilt_hygiene()?;

    // 3. Gate B: Camera rig invariants across all 7 presets + raycast DSP & O(1) node articulation on Sony decks
    for p in PRESET_CATALOG {
        let mut cam = TripodOrbitCamera::new(p.tripod, p.bounds);
        let eye0 = cam.eye_position();
        for _ in 0..300 {
            cam.tick(1.0 / 60.0);
        }
        if cam.eye_position() != eye0 {
            return Err(format!("{}: TripodPose drifted while idle", p.id));
        }
        cam.orbit_pixels(120.0, -45.0);
        cam.tick(0.1);
        cam.pan_pixels(48.0, -24.0, 1080.0);
        cam.zoom_wheel(1.5);
        cam.reset_to_tripod();
        for _ in 0..120 {
            cam.tick(1.0 / 60.0);
        }
        if cam.is_modified() {
            return Err(format!("{}: camera failed to reset to TripodPose", p.id));
        }
    }

    let str_preset = find_preset_by_id("hw-str-d2020").ok_or("missing hw-str-d2020")?;
    renderer.load_preset(str_preset)?;
    let str_cam = TripodOrbitCamera::new(str_preset.tripod, str_preset.bounds);
    let mut app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let controls = renderer
        .active_scene
        .as_ref()
        .ok_or("hw-str-d2020 missing active_scene")?
        .controls
        .clone();

    let mut picked_dbfb = false;
    let mut picked_surround = false;
    let mut picked_volume = false;
    let mut picked_eq = 0usize;
    let eq_targets_norm = [0.33_f32, 0.73, 0.40, 0.77, 0.65]; // [-4.1, +5.5, -2.4, +6.5, +3.6] dB

    for ctrl in &controls {
        let center = (ctrl.min + ctrl.max) * 0.5;
        let (px, py) = project_world_to_px(&str_cam, center, 1920.0, 1080.0);
        let hit = ray_intersect_controls(&controls, (px, py), (1920.0, 1080.0), &str_cam)
            .ok_or_else(|| format!("raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
        match hit.action {
            ControlAction::ToggleDbfb => {
                app.apply_control_action(hit.action, 1.0);
                picked_dbfb = true;
            }
            ControlAction::ToggleSurround => {
                app.apply_control_action(hit.action, 1.0);
                picked_surround = true;
            }
            ControlAction::Volume => {
                app.apply_control_action(hit.action, 0.76);
                renderer.set_master_volume_norm(0.76);
                picked_volume = true;
            }
            ControlAction::ParametricEqBand(b) => {
                app.apply_control_action(hit.action, eq_targets_norm[b.min(4)]);
                picked_eq += 1;
            }
            _ => {}
        }
    }
    if !(picked_dbfb && picked_surround && picked_volume && picked_eq == 5) {
        return Err(format!(
            "STR-D2020 raycast incomplete: dbfb={picked_dbfb} surround={picked_surround} vol={picked_volume} eq={picked_eq}"
        ));
    }
    let dsp_cmd = app.dsp_command();
    if !dsp_cmd.is_dbfb_enabled()
        || dsp_cmd.soundfield_venue() != SoundfieldVenue::Hall1
        || dsp_cmd.reverb_wet() < 0.25
        || dsp_cmd.parametric_band_l(1).gain_db < 4.0
    {
        return Err("STR-D2020 DspCommandHandle state failed to reflect raycast picks".into());
    }
    let mut wet_check = vec![[0.0_f32; 2]; 2048];
    app.audio.pump_headless_synth(&mut wet_check);
    if !wet_check.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
        return Err("STR-D2020 raycast wet DSP produced non-finite samples".into());
    }
    println!(
        "[PASS] F4 Raycast DSP Coupling [hw-str-d2020]: DBFB={} ({:.1} dB), Surround={:?}, Wet={:.2}, EQ5={:.1} dB",
        dsp_cmd.is_dbfb_enabled(),
        dsp_cmd.dbfb_gain_db(),
        dsp_cmd.soundfield_venue(),
        dsp_cmd.reverb_wet(),
        dsp_cmd.parametric_band_l(1).gain_db
    );

    // Wave 01 raycast picking -> DspCommandHandle & O(1) named node articulation checks
    for w_id in WAVE01_SONY_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 01 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 01 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.78);
        }
        let scene = renderer.active_scene.as_mut().unwrap();
        let probe_name = w_ctrls[0].name.clone();
        let before = scene
            .node_model_matrix(&probe_name)
            .ok_or_else(|| format!("{w_id}: missing node record for {probe_name}"))?;
        if !scene.set_node_rotation(&renderer.queue, &probe_name, Quat::from_rotation_z(0.35))
            || !scene.set_node_translation(&renderer.queue, &probe_name, Vec3::new(0.0, 0.005, 0.0))
            || !scene.set_node_scale(&renderer.queue, &probe_name, Vec3::splat(1.05))
        {
            return Err(format!("{w_id}: O(1) node articulation failed on {probe_name}"));
        }
        let after = scene.node_model_matrix(&probe_name).unwrap();
        if after == before {
            return Err(format!("{w_id}: node matrix did not change after O(1) override"));
        }
        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 01 Raycast & Articulation [{w_id}]: {} non-overlapping controls, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 02 raycast picking -> DspCommandHandle & O(1) named node articulation + 14-fader L/R test
    for w_id in WAVE02_SPECTRUM_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 02 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 02 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.72);
        }

        if w_id == "hw-seq-411" {
            // Explicitly validate all 14 articulated 3D fader caps (L0..L6, R0..R6):
            // O(1) vertical slot translation, live AABB tracking, and L/R DspCommandHandle decoupling.
            let mut fader_count = 0usize;
            for side in ['L', 'R'] {
                for b in 0..7 {
                    let fname = format!("Fader_{side}{b}");
                    let norm_v = if side == 'L' { 0.85 } else { 0.20 };
                    let ci = renderer
                        .active_scene
                        .as_ref()
                        .unwrap()
                        .controls
                        .iter()
                        .position(|c| c.name == fname)
                        .ok_or_else(|| format!("hw-seq-411 missing control node {fname}"))?;
                    let before_mat = renderer
                        .active_scene
                        .as_ref()
                        .unwrap()
                        .node_model_matrix(&fname)
                        .unwrap();
                    let before_cy = {
                        let c = &renderer.active_scene.as_ref().unwrap().controls[ci];
                        0.5 * (c.min.y + c.max.y)
                    };
                    renderer
                        .active_scene
                        .as_mut()
                        .unwrap()
                        .set_control_visual(&renderer.queue, ci, norm_v, true);
                    let after_mat = renderer
                        .active_scene
                        .as_ref()
                        .unwrap()
                        .node_model_matrix(&fname)
                        .unwrap();
                    let after_cy = {
                        let c = &renderer.active_scene.as_ref().unwrap().controls[ci];
                        0.5 * (c.min.y + c.max.y)
                    };
                    let expected_dy = (norm_v - 0.5) * sonora_render::GlbScene::FADER_TRAVEL_METERS;
                    if (after_mat.w_axis.y - (before_mat.w_axis.y + expected_dy)).abs() > 1.0e-4
                        || (after_cy - (before_cy + expected_dy)).abs() > 1.0e-4
                    {
                        return Err(format!(
                            "hw-seq-411 fader {fname} failed O(1) vertical translation/AABB update"
                        ));
                    }
                    let act = renderer.active_scene.as_ref().unwrap().controls[ci].action;
                    w_app.apply_control_action(act, norm_v);
                    fader_count += 1;
                }
            }
            if fader_count != 14 {
                return Err(format!("hw-seq-411 expected 14 faders, verified {fader_count}"));
            }
            let cmd = w_app.dsp_command();
            for &iso in &SEQ_7_TO_ISO_10_IDX {
                let gl = cmd.graphic_band_channel_db(EqChannel::LeftOrMid, iso);
                let gr = cmd.graphic_band_channel_db(EqChannel::RightOrSide, iso);
                if gl < 6.0 || gr > -5.0 {
                    return Err(format!(
                        "hw-seq-411 L/R graphic EQ decoupling failed on ISO band {iso}: L={gl:.2} dB, R={gr:.2} dB"
                    ));
                }
            }
        } else {
            let scene = renderer.active_scene.as_mut().unwrap();
            let probe_name = w_ctrls[0].name.clone();
            let before = scene
                .node_model_matrix(&probe_name)
                .ok_or_else(|| format!("{w_id}: missing node record for {probe_name}"))?;
            if !scene.set_node_rotation(&renderer.queue, &probe_name, Quat::from_rotation_z(0.35))
                || !scene.set_node_translation(&renderer.queue, &probe_name, Vec3::new(0.0, 0.005, 0.0))
                || !scene.set_node_scale(&renderer.queue, &probe_name, Vec3::splat(1.05))
            {
                return Err(format!("{w_id}: O(1) node articulation failed on {probe_name}"));
            }
            let after = scene.node_model_matrix(&probe_name).unwrap();
            if after == before {
                return Err(format!("{w_id}: node matrix did not change after O(1) override"));
            }
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 02 Raycast & Articulation [{w_id}]: {} non-overlapping controls, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 03 car audio raycast picking -> DspCommandHandle & O(1) micro-fader/chiclet/knob articulation
    for w_id in WAVE03_CAR_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 03 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 03 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.72);
        }

        if w_id == "car-sony-xe90mk2" {
            let stepped: [f32; 9] = [0.85, 0.72, 0.58, 0.35, 0.18, 0.42, 0.66, 0.80, 0.90];
            for b in 0..9 {
                let fname = format!("Fader_{b}");
                let norm_v = stepped[b];
                let ci = renderer
                    .active_scene
                    .as_ref()
                    .unwrap()
                    .controls
                    .iter()
                    .position(|c| c.name == fname)
                    .ok_or_else(|| format!("car-sony-xe90mk2 missing control node {fname}"))?;
                let before_mat = renderer
                    .active_scene
                    .as_ref()
                    .unwrap()
                    .node_model_matrix(&fname)
                    .unwrap();
                let before_cy = {
                    let c = &renderer.active_scene.as_ref().unwrap().controls[ci];
                    0.5 * (c.min.y + c.max.y)
                };
                renderer
                    .active_scene
                    .as_mut()
                    .unwrap()
                    .set_control_visual(&renderer.queue, ci, norm_v, true);
                let after_mat = renderer
                    .active_scene
                    .as_ref()
                    .unwrap()
                    .node_model_matrix(&fname)
                    .unwrap();
                let after_cy = {
                    let c = &renderer.active_scene.as_ref().unwrap().controls[ci];
                    0.5 * (c.min.y + c.max.y)
                };
                let expected_dy =
                    (norm_v - 0.5) * sonora_render::GlbScene::MICRO_FADER_TRAVEL_METERS;
                if (after_mat.w_axis.y - (before_mat.w_axis.y + expected_dy)).abs() > 1.0e-4
                    || (after_cy - (before_cy + expected_dy)).abs() > 1.0e-4
                {
                    return Err(format!(
                        "car-sony-xe90mk2 fader {fname} failed O(1) vertical micro-fader travel/AABB update"
                    ));
                }
                let act = renderer.active_scene.as_ref().unwrap().controls[ci].action;
                w_app.apply_control_action(act, norm_v);
                let expected_db = (norm_v - 0.5) * 24.0;
                let got_db = w_app.dsp_command().graphic_band_db(b + 1);
                if (got_db - expected_db).abs() > 0.1 {
                    return Err(format!(
                        "car-sony-xe90mk2 {fname} EQ band {} mismatch: got {got_db:.2} dB, expected {expected_db:.2} dB",
                        b + 1
                    ));
                }
            }
        } else if w_id == "car-alpine-3331" {
            for slot in 1..=6 {
                let bname = format!("Button_Chiclet_{slot}");
                let ctrl = w_ctrls
                    .iter()
                    .find(|c| c.name == bname)
                    .ok_or_else(|| format!("car-alpine-3331 missing {bname}"))?;
                w_app.apply_control_action(ctrl.action, 1.0);
                if w_app.dsp_command().is_dsp_bypassed() {
                    return Err(format!(
                        "car-alpine-3331 clicking {bname} did not engage live EQ"
                    ));
                }
            }
            let b0 = w_app.dsp_command().graphic_band_db(0);
            if b0 > -0.5 {
                return Err(format!(
                    "car-alpine-3331 chiclet 6 preset curve did not apply expected low-band cut (got {b0:.2} dB)"
                ));
            }
        } else if w_id == "car-sony-xe744" {
            let mut saw_sub = false;
            let mut saw_mem = 0usize;
            for ctrl in &w_ctrls {
                match ctrl.action {
                    ControlAction::ToggleDbfb => saw_sub = true,
                    ControlAction::RecallEqPreset(_) => saw_mem += 1,
                    _ => {}
                }
            }
            if !saw_sub
                || saw_mem != 4
                || !w_app.dsp_command().is_dbfb_enabled()
                || w_app.dsp_command().is_dsp_bypassed()
            {
                return Err(format!(
                    "car-sony-xe744 micro-key verification incomplete: sub={saw_sub} mem={saw_mem} dbfb={} bypass={}",
                    w_app.dsp_command().is_dbfb_enabled(),
                    w_app.dsp_command().is_dsp_bypassed()
                ));
            }
        } else {
            let scene = renderer.active_scene.as_mut().unwrap();
            let probe_name = "Knob_Volume";
            let before = scene
                .node_model_matrix(probe_name)
                .ok_or_else(|| format!("{w_id}: missing node record for {probe_name}"))?;
            if !scene.set_node_rotation(&renderer.queue, probe_name, Quat::from_rotation_z(0.45)) {
                return Err(format!("{w_id}: O(1) rotation failed on {probe_name}"));
            }
            let after = scene.node_model_matrix(probe_name).unwrap();
            if after == before {
                return Err(format!("{w_id}: Knob_Volume matrix did not change"));
            }
            let jog_before = scene
                .node_model_matrix("Knob_Jog")
                .ok_or_else(|| format!("{w_id}: missing node record for Knob_Jog"))?;
            if !scene.set_node_rotation(&renderer.queue, "Knob_Jog", Quat::from_rotation_z(-0.35)) {
                return Err(format!("{w_id}: O(1) rotation failed on Knob_Jog"));
            }
            if scene.node_model_matrix("Knob_Jog").unwrap() == jog_before {
                return Err(format!("{w_id}: Knob_Jog matrix did not change"));
            }
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 03 Raycast & Articulation [{w_id}]: {} non-overlapping controls, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 04 Pioneer OEL & Sony Black-Panel/Mobile ES raycast picking, pairwise AABB non-overlap & O(1) TRS
    for w_id in WAVE04_CAR_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 04 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 04 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        // Pairwise 3D AABB non-overlap across every interactive node collider
        for i in 0..w_ctrls.len() {
            for j in (i + 1)..w_ctrls.len() {
                let a = &w_ctrls[i];
                let b = &w_ctrls[j];
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: 3D collider AABB overlap between {} and {}",
                        a.name, b.name
                    ));
                }
            }
        }
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.78);
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        if scene.has_node("Knob_Volume") {
            let before = scene.node_model_matrix("Knob_Volume").unwrap();
            if !scene.set_node_rotation(&renderer.queue, "Knob_Volume", Quat::from_rotation_z(0.45)) {
                return Err(format!("{w_id}: O(1) rotation failed on Knob_Volume"));
            }
            if scene.node_model_matrix("Knob_Volume").unwrap() == before {
                return Err(format!("{w_id}: Knob_Volume matrix did not change"));
            }
        }
        if scene.has_node("Knob_Jog") {
            let jog_before = scene.node_model_matrix("Knob_Jog").unwrap();
            if !scene.set_node_rotation(&renderer.queue, "Knob_Jog", Quat::from_rotation_z(-0.35)) {
                return Err(format!("{w_id}: O(1) rotation failed on Knob_Jog"));
            }
            if scene.node_model_matrix("Knob_Jog").unwrap() == jog_before {
                return Err(format!("{w_id}: Knob_Jog matrix did not change"));
            }
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 04 Raycast & Articulation [{w_id}]: {} non-overlapping controls, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 05 Alpine 7909J/Biolite & Sony Motion Blade/XAV-9500ES raycast picking, AABB non-overlap & live DSP
    for w_id in WAVE05_CAR_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 05 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 05 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        // Pairwise 3D AABB non-overlap across every interactive node collider
        for i in 0..w_ctrls.len() {
            for j in (i + 1)..w_ctrls.len() {
                let a = &w_ctrls[i];
                let b = &w_ctrls[j];
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: 3D collider AABB overlap between {} and {}",
                        a.name, b.name
                    ));
                }
            }
        }
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.78);
        }

        if w_id == "car-alpine-7909" {
            for name in ["Button_Bbe", "Button_Sfc", "Button_Flat", "Button_Chiclet_1"] {
                if !w_ctrls.iter().any(|c| c.name == name) {
                    return Err(format!("{w_id}: missing control {name}"));
                }
            }
            // Re-engage bypass-off via BBE + SFC + Chiclet explicitly
            let bbe = w_ctrls.iter().find(|c| c.name == "Button_Bbe").unwrap();
            let sfc = w_ctrls.iter().find(|c| c.name == "Button_Sfc").unwrap();
            let mut test_app =
                SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
            test_app.apply_control_action(bbe.action, 1.0);
            test_app.apply_control_action(sfc.action, 1.0);
            if !test_app.dsp_command().is_dbfb_enabled()
                || test_app.dsp_command().soundfield_venue() == SoundfieldVenue::Bypass
            {
                return Err(format!("{w_id}: BBE/S.F.C. failed to engage DspCommandHandle"));
            }
        } else if w_id == "car-alpine-cda9887" {
            if !w_ctrls.iter().any(|c| c.name == "Button_Imprint")
                || !w_ctrls.iter().any(|c| c.name == "Button_Source")
            {
                return Err(format!("{w_id}: missing IMPRINT or SOURCE wing buttons"));
            }
        } else if w_id == "car-sony-cdx-m8800" {
            if !w_ctrls.iter().any(|c| c.name == "Button_Bbe")
                || !w_ctrls.iter().any(|c| c.name == "Button_Dso")
            {
                return Err(format!("{w_id}: missing BBE or DSO Motion Blade keys"));
            }
        } else if w_id == "car-sony-mobile-es" {
            for b in 0..10 {
                let tname = format!("Touch_Eq_{b}");
                let tc = w_ctrls
                    .iter()
                    .find(|c| c.name == tname)
                    .ok_or_else(|| format!("{w_id}: missing {tname}"))?;
                let norm_v = if b % 2 == 0 { 0.75 } else { 0.30 };
                w_app.apply_control_action(tc.action, norm_v);
                let expected_db = (norm_v - 0.5) * 24.0;
                let got_db = w_app.dsp_command().graphic_band_db(b);
                if (got_db - expected_db).abs() > 0.1 {
                    return Err(format!(
                        "{w_id}: {tname} EQ band {b} mismatch: got {got_db:.2} dB, expected {expected_db:.2} dB"
                    ));
                }
            }
            for req in [
                "Button_VolumeDown",
                "Button_VolumeUp",
                "Button_Home",
                "Button_Voice",
                "Button_TrackPrev",
                "Button_TrackNext",
            ] {
                if !w_ctrls.iter().any(|c| c.name == req) {
                    return Err(format!("{w_id}: missing bottom hardware key {req}"));
                }
            }
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        if scene.has_node("Knob_Volume") {
            let before = scene.node_model_matrix("Knob_Volume").unwrap();
            if !scene.set_node_rotation(&renderer.queue, "Knob_Volume", Quat::from_rotation_z(0.45)) {
                return Err(format!("{w_id}: O(1) rotation failed on Knob_Volume"));
            }
            if scene.node_model_matrix("Knob_Volume").unwrap() == before {
                return Err(format!("{w_id}: Knob_Volume matrix did not change"));
            }
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 05 Raycast & Articulation [{w_id}]: {} non-overlapping controls, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 06 Sony XE-8MkII/Xplod CDX-M630, Alpine CDA-7930 & Pioneer DEH-P9400MP raycast picking & DSP verification
    for w_id in WAVE06_CAR_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 06 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 06 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        // Pairwise 3D AABB non-overlap across every interactive node collider
        for i in 0..w_ctrls.len() {
            for j in (i + 1)..w_ctrls.len() {
                let a = &w_ctrls[i];
                let b = &w_ctrls[j];
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: 3D collider AABB overlap between {} and {}",
                        a.name, b.name
                    ));
                }
            }
        }
        // Fire each control action strictly ONCE per assertion (never duplicating toggle actions)
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.78);
        }

        if w_app.dsp_command().is_dsp_bypassed() {
            return Err(format!(
                "{w_id}: DSP remained bypassed after single-pass raycast controls"
            ));
        }
        if !w_app.dsp_command().is_dbfb_enabled() {
            return Err(format!(
                "{w_id}: ToggleDbfb control did not engage DBFB/SUB/MBP/BBE/ASL"
            ));
        }

        match w_id {
            "car-sony-xe8mk2" => {
                for req in [
                    "Button_Defeat",
                    "Button_Subwoofer",
                    "Button_Vocal",
                    "Button_Jazz",
                    "Button_Rock",
                    "Button_Flat",
                    "Button_BandPrev",
                    "Button_BandNext",
                    "Button_LevelUp",
                    "Button_LevelDown",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
            }
            "car-sony-xplod-m630" => {
                for req in ["Button_Source", "Button_Dso", "Button_Mbp"] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
                if w_app.dsp_command().soundfield_venue() == SoundfieldVenue::Bypass {
                    return Err(format!("{w_id}: DSO toggle did not engage soundfield"));
                }
            }
            "car-alpine-cda7930" => {
                for req in [
                    "Button_Source",
                    "Knob_Volume",
                    "Button_Bbe",
                    "Button_Sfc",
                    "Button_Chiclet_1",
                    "Button_Chiclet_6",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
                if w_app.dsp_command().soundfield_venue() == SoundfieldVenue::Bypass {
                    return Err(format!("{w_id}: SFC toggle did not engage soundfield"));
                }
            }
            "car-pioneer-deh-p9400mp" => {
                for req in [
                    "Button_Source",
                    "Knob_Volume",
                    "Knob_Audio",
                    "Button_Asl",
                    "Button_Sfeq",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
                if w_app.dsp_command().soundfield_venue() == SoundfieldVenue::Bypass {
                    return Err(format!("{w_id}: SFEQ toggle did not engage soundfield"));
                }
            }
            _ => {}
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        for knob in ["Knob_Volume", "Knob_Audio"] {
            if scene.has_node(knob) {
                let before = scene.node_model_matrix(knob).unwrap();
                if !scene.set_node_rotation(&renderer.queue, knob, Quat::from_rotation_z(0.45)) {
                    return Err(format!("{w_id}: O(1) rotation failed on {knob}"));
                }
                if scene.node_model_matrix(knob).unwrap() == before {
                    return Err(format!("{w_id}: {knob} matrix did not change"));
                }
            }
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 06 Raycast & Articulation [{w_id}]: {} non-overlapping controls, DSP active, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 07 JVC El Kameleon, Kenwood eXcelon KDC-X969, Eclipse CD8455 & AudioControl SA-3055/Epicenter
    for w_id in WAVE07_CAR_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 07 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 07 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        // Pairwise 3D AABB non-overlap across every interactive node collider
        for i in 0..w_ctrls.len() {
            for j in (i + 1)..w_ctrls.len() {
                let a = &w_ctrls[i];
                let b = &w_ctrls[j];
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: 3D collider AABB overlap between {} and {}",
                        a.name, b.name
                    ));
                }
            }
        }
        // Single-fire toggle assertion: hit every control once from Tripod view
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.78);
        }

        if w_app.dsp_command().is_dsp_bypassed() {
            return Err(format!(
                "{w_id}: DSP remained bypassed after single-pass raycast controls"
            ));
        }
        if !w_app.dsp_command().is_dbfb_enabled() {
            return Err(format!(
                "{w_id}: ToggleDbfb control did not engage BBE/Epicenter"
            ));
        }
        if w_app.dsp_command().soundfield_venue() == SoundfieldVenue::Bypass {
            return Err(format!(
                "{w_id}: ToggleSurround control did not engage soundfield"
            ));
        }

        match w_id {
            "car-jvc-kameleon" => {
                for req in [
                    "Touch_Source",
                    "Touch_VolDown",
                    "Touch_VolUp",
                    "Touch_Bbe",
                    "Touch_Preset_1",
                    "Touch_Preset_2",
                    "Touch_Ieq",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
            }
            "car-kenwood-kdc" => {
                for req in [
                    "Button_Source",
                    "Knob_Volume",
                    "Knob_Jog",
                    "Button_Bbe",
                    "Button_SrsWow",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
            }
            "car-eclipse-dsp" => {
                for req in [
                    "Button_Source",
                    "Knob_Volume",
                    "Knob_Jog",
                    "Button_Bbe",
                    "Button_ProMode",
                    "Button_Flat",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
            }
            "car-audiocontrol-eqs" => {
                for req in [
                    "Knob_SplRange",
                    "Button_Source",
                    "Button_Flat",
                    "Knob_Sweep",
                    "Knob_Wide",
                    "Button_Epicenter",
                    "Button_Surround",
                ] {
                    if !w_ctrls.iter().any(|c| c.name == req) {
                        return Err(format!("{w_id}: missing control {req}"));
                    }
                }
            }
            _ => {}
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        let probe_rot = ["Knob_Volume", "Knob_Jog", "Knob_SplRange", "Knob_Sweep", "Knob_Wide"];
        let mut rotated_any = false;
        for knob in probe_rot {
            if scene.has_node(knob) {
                let before = scene.node_model_matrix(knob).unwrap();
                if !scene.set_node_rotation(&renderer.queue, knob, Quat::from_rotation_z(0.45)) {
                    return Err(format!("{w_id}: O(1) rotation failed on {knob}"));
                }
                if scene.node_model_matrix(knob).unwrap() == before {
                    return Err(format!("{w_id}: {knob} matrix did not change"));
                }
                rotated_any = true;
            }
        }
        if !rotated_any && scene.has_node("Touch_Bbe") {
            let before = scene.node_model_matrix("Touch_Bbe").unwrap();
            if !scene.set_node_translation(&renderer.queue, "Touch_Bbe", Vec3::new(0.0, 0.001, 0.0)) {
                return Err(format!("{w_id}: O(1) translation failed on Touch_Bbe"));
            }
            if scene.node_model_matrix("Touch_Bbe").unwrap() == before {
                return Err(format!("{w_id}: Touch_Bbe matrix did not change"));
            }
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 07 Raycast & Articulation [{w_id}]: {} non-overlapping controls, DSP active, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 08 automotive & cockpit raycast picking -> DspCommandHandle & O(1) articulation
    for w_id in WAVE08_AUTOMOTIVE_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 08 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 08 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.72);
        }

        let required: &[&str] = match w_id {
            "car-jdm-tower" => &[
                "Knob_Volume",
                "Button_Hall",
                "Button_Live",
                "Button_Studio",
                "Button_BassDrive",
            ],
            "auto8-r34mfd" => &[
                "Button_Disp",
                "Button_Mode",
                "Button_Peak",
                "Button_Scale",
                "Button_Eq",
                "Knob_Joystick",
            ],
            "cin3d-wangan-cockpit" => &[
                "Knob_Volume",
                "Button_Dbfb",
                "Button_Surround",
                "Button_Eq",
            ],
            _ => &[],
        };
        for req in required {
            if !w_ctrls.iter().any(|c| c.name == *req) {
                return Err(format!("{w_id}: missing required control {req}"));
            }
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        let probe_knob = if scene.has_node("Knob_Volume") {
            "Knob_Volume"
        } else {
            "Knob_Joystick"
        };
        let before = scene
            .node_model_matrix(probe_knob)
            .ok_or_else(|| format!("{w_id}: missing node record for {probe_knob}"))?;
        if !scene.set_node_rotation(&renderer.queue, probe_knob, Quat::from_rotation_z(0.45)) {
            return Err(format!("{w_id}: O(1) rotation failed on {probe_knob}"));
        }
        if scene.node_model_matrix(probe_knob).unwrap() == before {
            return Err(format!("{w_id}: {probe_knob} matrix did not change"));
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 08 Raycast & Articulation [{w_id}]: {} non-overlapping controls, DSP active, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 09 mastering bridges, DJ deck, SDR panadapter, harmonic spiral & RSA5126B DPX
    // raycast picking, collider non-overlap, live display coupling & O(1) articulation.
    for w_id in WAVE09_MASTERING_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 09 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 09 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        // Pairwise 3D AABB non-overlap across every interactive node collider
        for i in 0..w_ctrls.len() {
            for j in (i + 1)..w_ctrls.len() {
                let a = &w_ctrls[i];
                let b = &w_ctrls[j];
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: 3D collider AABB overlap between {} and {}",
                        a.name, b.name
                    ));
                }
            }
        }
        // Single-pass raycast hit check (no duplicate stateful toggle loops!)
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.72);
        }

        let required: &[&str] = match w_id {
            "spec-rtsa-dpx" => &[
                "Knob_Freq",
                "Knob_Span",
                "Knob_Ampl",
                "Button_DpxPeak",
                "Button_DpxHold",
                "Button_DpxPreset",
                "Button_DpxFlat",
            ],
            "rgb-waveform" => &[
                "Button_Cue",
                "Button_Play",
                "Knob_BrowseZoom",
                "Button_BeatSync",
            ],
            "tele-sdr-waterfall" => &[
                "Knob_Vfo",
                "Knob_Pbt",
                "Knob_Filter",
                "Button_Mode",
                "Button_Band",
            ],
            "harmonic-spiral" => &[
                "Knob_SpiralGain",
                "Knob_SpiralTilt",
                "Knob_SpiralLink",
                "Button_SpiralLock",
            ],
            "tonal-balance" => &[
                "Button_Modern",
                "Button_Acoustic",
                "Button_Club",
                "Knob_MasterTrim",
            ],
            _ => &[],
        };
        for req in required {
            if !w_ctrls.iter().any(|c| c.name == *req) {
                return Err(format!("{w_id}: missing required control {req}"));
            }
        }

        // Verify live display runtime coupling via DspCommandHandle -> renderer.sync_dsp_state
        match w_id {
            "spec-rtsa-dpx" => {
                let k_freq = w_ctrls.iter().find(|c| c.name == "Knob_Freq").unwrap();
                let k_span = w_ctrls.iter().find(|c| c.name == "Knob_Span").unwrap();
                w_app.apply_control_action(k_freq.action, 0.85);
                w_app.apply_control_action(k_span.action, 0.90);
                renderer.set_master_volume_norm(0.85);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let rt = renderer
                    .wave09_mastering_rt
                    .as_ref()
                    .ok_or("spec-rtsa-dpx missing wave09_mastering_rt")?;
                if rt.dpx_center_shift() <= 0.15 || rt.dpx_span_zoom() <= 2.4 || rt.dpx_ref_dbm() <= 4.0 {
                    return Err(format!(
                        "spec-rtsa-dpx DPX coupling failed: shift={} zoom={} ref={}",
                        rt.dpx_center_shift(),
                        rt.dpx_span_zoom(),
                        rt.dpx_ref_dbm()
                    ));
                }
            }
            "tele-sdr-waterfall" => {
                let k_vfo = w_ctrls.iter().find(|c| c.name == "Knob_Vfo").unwrap();
                let k_flt = w_ctrls.iter().find(|c| c.name == "Knob_Filter").unwrap();
                w_app.apply_control_action(k_vfo.action, 0.20);
                w_app.apply_control_action(k_flt.action, 0.15);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let (vfo_lo, bw_lo) = {
                    let rt = renderer.wave09_mastering_rt.as_ref().unwrap();
                    (rt.vfo_center_norm(), rt.vfo_bw_khz())
                };
                w_app.apply_control_action(k_vfo.action, 0.80);
                w_app.apply_control_action(k_flt.action, 0.90);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let (vfo_hi, bw_hi) = {
                    let rt = renderer.wave09_mastering_rt.as_ref().unwrap();
                    (rt.vfo_center_norm(), rt.vfo_bw_khz())
                };
                if vfo_hi <= vfo_lo + 0.35 || bw_hi <= bw_lo + 7.0 {
                    return Err(format!(
                        "tele-sdr-waterfall VFO/Filter coupling failed: vfo {vfo_lo:.3}->{vfo_hi:.3}, bw {bw_lo:.2}->{bw_hi:.2}"
                    ));
                }
            }
            "tonal-balance" => {
                let b_mod = w_ctrls.iter().find(|c| c.name == "Button_Modern").unwrap();
                let b_aco = w_ctrls.iter().find(|c| c.name == "Button_Acoustic").unwrap();
                let b_clb = w_ctrls.iter().find(|c| c.name == "Button_Club").unwrap();

                w_app.apply_control_action(b_mod.action, 1.0);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let (p0, w0) = {
                    let rt = renderer.wave09_mastering_rt.as_ref().unwrap();
                    (rt.tonal_profile_idx(), rt.tonal_target_windows())
                };
                w_app.apply_control_action(b_aco.action, 1.0);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let (p1, w1) = {
                    let rt = renderer.wave09_mastering_rt.as_ref().unwrap();
                    (rt.tonal_profile_idx(), rt.tonal_target_windows())
                };
                w_app.apply_control_action(b_clb.action, 1.0);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let (p2, w2) = {
                    let rt = renderer.wave09_mastering_rt.as_ref().unwrap();
                    (rt.tonal_profile_idx(), rt.tonal_target_windows())
                };
                if p0 != 0 || p1 != 1 || p2 != 2 || w0 == w1 || w1 == w2 {
                    return Err(format!(
                        "tonal-balance profile coupling failed: profiles=({p0},{p1},{p2})"
                    ));
                }
            }
            _ => {}
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        let probe_knob = match w_id {
            "spec-rtsa-dpx" => "Knob_Freq",
            "rgb-waveform" => "Knob_BrowseZoom",
            "tele-sdr-waterfall" => "Knob_Vfo",
            "harmonic-spiral" => "Knob_SpiralGain",
            _ => "Knob_MasterTrim",
        };
        let before = scene
            .node_model_matrix(probe_knob)
            .ok_or_else(|| format!("{w_id}: missing node record for {probe_knob}"))?;
        if !scene.set_node_rotation(&renderer.queue, probe_knob, Quat::from_rotation_z(0.45)) {
            return Err(format!("{w_id}: O(1) rotation failed on {probe_knob}"));
        }
        if scene.node_model_matrix(probe_knob).unwrap() == before {
            return Err(format!("{w_id}: {probe_knob} matrix did not change"));
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 09 Raycast & Coupling [{w_id}]: {} non-overlapping controls, live DSP coupling=OK, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    // Wave 10 bespoke 3D mastering & harmonic consoles: loudness radar, log spectrogram,
    // hooded M/S vectorscope, 8-band correlometer, and illuminated glass Euler Tonnetz.
    for w_id in WAVE10_MASTERING_IDS {
        let wp = find_preset_by_id(w_id).ok_or("missing Wave 10 preset")?;
        renderer.load_preset(wp)?;
        let w_cam = TripodOrbitCamera::new(wp.tripod, wp.bounds);
        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or("Wave 10 missing active_scene")?
            .controls
            .clone();
        if w_ctrls.is_empty() {
            return Err(format!("{w_id}: no interactive raycast controls found"));
        }
        // Pairwise 3D AABB non-overlap across every interactive node collider
        for i in 0..w_ctrls.len() {
            for j in (i + 1)..w_ctrls.len() {
                let a = &w_ctrls[i];
                let b = &w_ctrls[j];
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: 3D collider AABB overlap between {} and {}",
                        a.name, b.name
                    ));
                }
            }
        }
        // Single-pass raycast hit check (fire each stateful toggle action strictly once)
        for (idx, ctrl) in w_ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{w_id}: raycast aimed at {} hit {} instead (AABB overlap)",
                    ctrl.name, w_ctrls[hit.control_index].name
                ));
            }
            w_app.apply_control_action(hit.action, 0.76);
        }

        let cmd = w_app.dsp_command();
        if cmd.is_dsp_bypassed()
            || !cmd.is_dbfb_enabled()
            || cmd.soundfield_venue() == SoundfieldVenue::Bypass
        {
            return Err(format!(
                "{w_id}: single-pass raycast toggle check failed (bypass={}, dbfb={}, venue={:?})",
                cmd.is_dsp_bypassed(),
                cmd.is_dbfb_enabled(),
                cmd.soundfield_venue()
            ));
        }

        let required: &[&str] = match w_id {
            "loudness-radar" => &[
                "Knob_RadarScale",
                "Button_RadarMode",
                "Button_RadarRta",
                "Button_RadarReset",
            ],
            "spectrogram" => &[
                "Knob_FreqZoom",
                "Knob_FloorThresh",
                "Button_SpecPalette",
                "Button_SpecHold",
            ],
            "vectorscope" => &[
                "Knob_ScopeGain",
                "Knob_ScopePersist",
                "Button_ScopeMode",
                "Button_ScopeHold",
            ],
            "multiband-correlometer" => &[
                "Touch_Eq_0",
                "Touch_Eq_1",
                "Touch_Eq_2",
                "Touch_Eq_3",
                "Touch_Eq_4",
                "Touch_Eq_5",
                "Touch_Eq_6",
                "Touch_Eq_7",
                "Knob_MasterTrim",
                "Button_MonoCheck",
                "Button_PhaseHold",
            ],
            "tonnetz-harmony" => &[
                "Knob_HarmonicDecay",
                "Knob_TonnetzSens",
                "Button_TriadLock",
                "Button_FifthsGrid",
            ],
            _ => &[],
        };
        for req in required {
            if !w_ctrls.iter().any(|c| c.name == *req) {
                return Err(format!("{w_id}: missing required control {req}"));
            }
        }

        // Verify live DspCommandHandle -> renderer.sync_dsp_state -> wave10_mastering_rt coupling
        match w_id {
            "spectrogram" => {
                let k_zoom = w_ctrls.iter().find(|c| c.name == "Knob_FreqZoom").unwrap();
                w_app.apply_control_action(k_zoom.action, 0.20);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let z_lo = renderer
                    .wave10_mastering_rt
                    .as_ref()
                    .ok_or("spectrogram missing wave10_mastering_rt")?
                    .spec_freq_zoom();
                w_app.apply_control_action(k_zoom.action, 0.85);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let z_hi = renderer.wave10_mastering_rt.as_ref().unwrap().spec_freq_zoom();
                if z_hi <= z_lo + 0.35 {
                    return Err(format!(
                        "spectrogram Knob_FreqZoom coupling failed: {z_lo:.3} -> {z_hi:.3}"
                    ));
                }
            }
            "vectorscope" => {
                let k_per = w_ctrls.iter().find(|c| c.name == "Knob_ScopePersist").unwrap();
                w_app.apply_control_action(k_per.action, 0.15);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let p_lo = renderer
                    .wave10_mastering_rt
                    .as_ref()
                    .ok_or("vectorscope missing wave10_mastering_rt")?
                    .scope_persist();
                w_app.apply_control_action(k_per.action, 0.90);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let p_hi = renderer.wave10_mastering_rt.as_ref().unwrap().scope_persist();
                if p_hi <= p_lo + 0.05 {
                    return Err(format!(
                        "vectorscope Knob_ScopePersist coupling failed: {p_lo:.3} -> {p_hi:.3}"
                    ));
                }
            }
            "tonnetz-harmony" => {
                let k_dec = w_ctrls.iter().find(|c| c.name == "Knob_HarmonicDecay").unwrap();
                w_app.apply_control_action(k_dec.action, 0.15);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let d_lo = renderer
                    .wave10_mastering_rt
                    .as_ref()
                    .ok_or("tonnetz-harmony missing wave10_mastering_rt")?
                    .tonnetz_decay();
                w_app.apply_control_action(k_dec.action, 0.90);
                renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
                let d_hi = renderer.wave10_mastering_rt.as_ref().unwrap().tonnetz_decay();
                if d_hi <= d_lo + 0.12 {
                    return Err(format!(
                        "tonnetz-harmony Knob_HarmonicDecay coupling failed: {d_lo:.3} -> {d_hi:.3}"
                    ));
                }
            }
            _ => {}
        }

        let scene = renderer.active_scene.as_mut().unwrap();
        let probe_knob = match w_id {
            "loudness-radar" => "Knob_RadarScale",
            "spectrogram" => "Knob_FreqZoom",
            "vectorscope" => "Knob_ScopeGain",
            "multiband-correlometer" => "Knob_MasterTrim",
            _ => "Knob_HarmonicDecay",
        };
        let before = scene
            .node_model_matrix(probe_knob)
            .ok_or_else(|| format!("{w_id}: missing node record for {probe_knob}"))?;
        if !scene.set_node_rotation(&renderer.queue, probe_knob, Quat::from_rotation_z(0.45)) {
            return Err(format!("{w_id}: O(1) rotation failed on {probe_knob}"));
        }
        if scene.node_model_matrix(probe_knob).unwrap() == before {
            return Err(format!("{w_id}: {probe_knob} matrix did not change"));
        }

        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }
        println!(
            "[PASS] Wave 10 Raycast & Coupling [{w_id}]: {} non-overlapping controls, single-fire toggles=OK, live DSP coupling=OK, O(1) TRS=OK",
            w_ctrls.len()
        );
    }

    suites::wave11::run_wave11_suite_gates(&mut renderer, &snap)?;
    suites::wave12::run_wave12_suite_gates(&mut renderer, &snap)?;
    suites::wave13::run_wave13_suite_gates(&mut renderer, &snap)?;
    suites::wave14::run_wave14_suite_gates(&mut renderer, &snap)?;
    suites::wave15::run_wave15_suite_gates(&mut renderer, &snap)?;
    suites::wave16::run_wave16_suite_gates(&mut renderer, &snap)?;
    suites::wave17a::run_wave17a_suite_gates(&mut renderer, &snap)?;
    suites::wave17b::run_wave17b_suite_gates(&mut renderer, &snap)?;
    suites::wave18a::run_wave18a_suite_gates(&mut renderer, &snap)?;
    suites::wave18b::run_wave18b_suite_gates(&mut renderer, &snap)?;
    suites::wave19::run_wave19_suite_gates(&mut renderer, &snap)?;
    suites::wave20::run_wave20_suite_gates(&mut renderer, &snap)?;
    suites::wave21::run_wave21_suite_gates(&mut renderer, &snap)?;
    suites::wave22::run_wave22_suite_gates(&mut renderer, &snap)?;
    suites::wave_kinematics_cad::run_kinematics_cad_suite_gates(&mut renderer, &snap)?;

    // 4. Gate C: multi-aspect soak across all 90 presets x 3 viewports (390x844, 1920x1080, 5120x1440)
    if soak {
        let soak_start = Instant::now();
        let soak_iters = (PRESET_CATALOG.len() * 2).max(120);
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

        let mut preset_vram_base: HashMap<usize, u64> = HashMap::new();
        let mut viewport_fixed_base: HashMap<usize, u64> = HashMap::new();
        let mut checked_hdr_pairs = 0usize;
        let mut ui_state = StudioUiState::default();

        for iter in 0..soak_iters {
            let p_idx = iter % PRESET_CATALOG.len();
            let v_idx = (p_idx + iter / PRESET_CATALOG.len()) % viewports.len();
            let (w, h) = viewports[v_idx];
            let preset = &PRESET_CATALOG[p_idx];

            assert_zero_ui_overlaps(w, h)?;

            synth.fill_stereo(&mut step_buf);
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            if !snap.all_floats_finite() {
                return Err(format!("non-finite snapshot during soak iter {iter}"));
            }

            renderer.load_preset(preset)?;
            if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
                return Err(format!(
                    "soak iter {iter}: active VRAM {} > 35 MB",
                    renderer.vram.active_preset_bytes
                ));
            }
            ui_state.preset_title = preset.title.into();
            ui_state.preset_realm = preset.realm;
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

            let active_b = renderer.vram.active_preset_bytes;
            let fixed_b = tel.resident_vram_bytes.saturating_sub(active_b);
            if let Some(&base_p) = preset_vram_base.get(&p_idx) {
                if active_b != base_p {
                    return Err(format!(
                        "preset VRAM leak detected at soak iter {iter} ({} @ {w}x{h}): cur={active_b} vs base={base_p}",
                        preset.id
                    ));
                }
            } else {
                preset_vram_base.insert(p_idx, active_b);
            }
            if let Some(&base_v) = viewport_fixed_base.get(&v_idx) {
                if fixed_b != base_v {
                    return Err(format!(
                        "viewport VRAM leak detected at soak iter {iter} ({} @ {w}x{h}): cur={fixed_b} vs base={base_v}",
                        preset.id
                    ));
                }
            } else {
                viewport_fixed_base.insert(v_idx, fixed_b);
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

        renderer.unload_preset();
        if renderer.vram.active_preset_bytes != 0 {
            return Err(format!(
                "unload_preset leaked {} active bytes",
                renderer.vram.active_preset_bytes
            ));
        }
        println!(
            "[PASS] F4 {soak_iters}-Switch Multi-Aspect Soak ({checked_hdr_pairs} preset x viewport pairs checked): 0-byte VRAM leak, 0 UI overlaps, 0 non-finite HDR pixels ({:.2}s)",
            soak_start.elapsed().as_secs_f64()
        );
    }

    // 5. Gate D: 1080p & 5K Tripod + Askew (+32°, -18° orbited + view-plane panned) PNG Snapshots
    if snapshots {
        // Engage vivid representative active DSP on hw-str-d2020 so badges & coral EQ pips read sharply
        let mut active_dsp = DspChainState::default();
        active_dsp.dsp_bypass = false;
        active_dsp.dbfb_enabled = true;
        active_dsp.dbfb_gain_db = 6.5;
        active_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
        active_dsp.reverb_wet = 0.30;
        let gains = [-4.0_f32, 5.5, -2.5, 6.5, 3.5];
        for i in 0..5 {
            active_dsp.parametric_eq_l[i].freq_hz = DEFAULT_PARAMETRIC_5_FREQS_HZ[i];
            active_dsp.parametric_eq_l[i].gain_db = gains[i];
            active_dsp.parametric_eq_l[i].q = 0.85;
        }
        renderer.sync_dsp_state(&active_dsp);
        renderer.set_master_volume_norm(0.76);

        let presets_meta = [
            ("hw-str-d2020", "hw_str_d2020"),
            ("cin3d-brutalist-sanctuary", "cin3d_brutalist_sanctuary"),
            ("minimeters-quad", "minimeters_quad"),
        ];

        for (id, slug) in presets_meta {
            let preset = find_preset_by_id(id).ok_or("missing snapshot preset")?;
            renderer.load_preset(preset)?;

            // Warm up compute persistence/advection buffers for rich first-capture visuals
            let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
            let warmup_iters = match id {
                "minimeters-quad" => 8,
                "cin3d-brutalist-sanctuary" => 4,
                _ => 2,
            };
            for _ in 0..warmup_iters {
                synth.fill_stereo(&mut step_buf);
                analyzer.process_stereo_frames(&step_buf);
                snap = rx.read().clone();
                let _ = renderer.render_to_view(&dummy_view, 1920, 1080, &warmup_cam, &snap, |_, _, _, _, _, _| {});
            }

            // Visually rotate Knob_Volume & active LED button jewels on hw-str-d2020 snapshot
            if id == "hw-str-d2020" {
                if let Some(scene) = renderer.active_scene.as_mut() {
                    for ci in 0..scene.controls.len() {
                        match scene.controls[ci].action {
                            ControlAction::ToggleDbfb | ControlAction::ToggleSurround => {
                                scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                            }
                            ControlAction::Volume => {
                                scene.set_control_visual(&renderer.queue, ci, 0.76, false);
                            }
                            ControlAction::ParametricEqBand(b) => {
                                let nv = (gains[b.min(4)] / 24.0 + 0.5).clamp(0.0, 1.0);
                                scene.set_control_visual(&renderer.queue, ci, nv, false);
                            }
                            _ => {}
                        }
                    }
                }
            }

            let ui_state = StudioUiState {
                preset_title: preset.title.into(),
                preset_realm: preset.realm,
                audio_device_label: "Ref Mastering Mix".into(),
                dsp_bypass: id != "hw-str-d2020",
                eq_overlay: EqOverlayMode::Off,
                quality: renderer.quality,
                bar_opacity: 1.0,
                fps: 60.0,
                frame_ms: 16.6,
                draw_calls: 0,
                ..Default::default()
            };

            for (res_tag, w, h) in [("1080p", 1920_u32, 1080_u32), ("5k", 5120_u32, 1440_u32)] {
                let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
                let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
                askew_cam.yaw_rad = 32.0_f32.to_radians();
                askew_cam.pitch_rad = -18.0_f32.to_radians();
                askew_cam.pan_pixels(42.0, -18.0, h as f32);
                tripod_cam.tick(0.0);

                for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
                    let (rgba, tel) =
                        renderer.render_offscreen_rgba(w, h, cam, &snap, |dev, q, enc, view, uw, uh| {
                            ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                        })?;
                    let out_path_s = format!("artifacts/renders/f4_{slug}_{res_tag}_{pose_tag}.png");
                    SonoraRenderer::save_rgba_png(Path::new(&out_path_s), w, h, &rgba)?;
                    println!(
                        "[PASS] Snapshot {out_path_s} (in={}x{}, out={}x{}, {} DC, {} tris, {:.2} MB preset)",
                        tel.internal_res.0,
                        tel.internal_res.1,
                        tel.output_res.0,
                        tel.output_res.1,
                        tel.draw_calls,
                        tel.triangles,
                        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
                    );
                }
            }
        }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stage_f2_full_verification_gate() {
        run_all_stage_f2_gates(100_000, false).expect("Stage F2 verification gate must pass");
    }
}
