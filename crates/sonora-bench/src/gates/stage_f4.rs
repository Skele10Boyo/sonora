#![allow(unused_imports)]
use std::collections::HashMap;
use std::io::Cursor;
use std::path::Path;
use std::time::Instant;

use crate::gates::stage_f3::assert_zero_ui_overlaps;
use crate::gates::stage_f3_silence::verify_silence_drops_to_zero;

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
use crate::audits::render_phase1_audit_pngs;
use crate::common::*;

pub fn run_stage_f4_verification_gate(soak: bool, snapshots: bool) -> Result<(), String> {
    let total_start = Instant::now();

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    // 1. Gate A: Catalog classification (92 total: 40 physical faceplates / 52 bare) & native-DPI 2D rendering
    if PRESET_CATALOG.len() != 92 {
        return Err(format!(
            "expected exactly 92 active presets in PRESET_CATALOG, found {}",
            PRESET_CATALOG.len()
        ));
    }
    let fp_count = PRESET_CATALOG
        .iter()
        .filter(|p| p.has_physical_faceplate)
        .count();
    let bare_count = PRESET_CATALOG.len() - fp_count;
    if fp_count != 40 || bare_count != 52 {
        return Err(format!(
            "expected 40 faceplate / 52 bare presets, got {fp_count} faceplate / {bare_count} bare"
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

