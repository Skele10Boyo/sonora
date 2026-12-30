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

