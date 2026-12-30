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

