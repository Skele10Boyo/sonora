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

