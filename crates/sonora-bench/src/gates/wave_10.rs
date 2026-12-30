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

