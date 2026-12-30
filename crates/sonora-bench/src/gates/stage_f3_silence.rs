#![allow(unused_imports)]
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
use crate::common::*;

pub(crate) fn verify_wasapi_callback_stall_decays_to_zero() -> Result<(), String> {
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

pub(crate) fn verify_silence_drops_to_zero(renderer: &mut SonoraRenderer) -> Result<(), String> {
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

