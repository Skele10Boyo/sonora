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

