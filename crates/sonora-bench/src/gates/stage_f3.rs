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

use super::stage_f3_silence::{verify_silence_drops_to_zero, verify_wasapi_callback_stall_decays_to_zero};

pub fn run_stage_f3_verification_gate() -> Result<(), String> {
    let total_start = Instant::now();

    // 1. Validate purged assets/ budget (< 20 MB total, zero retired assets/models/)
    let assets_dir = Path::new("assets");
    if assets_dir.join("models").exists() {
        return Err("retired assets/models/ directory must not exist".into());
    }
    let total_bytes = dir_size_bytes(assets_dir)?;
    let total_mb = total_bytes as f64 / (1024.0 * 1024.0);
    if total_mb >= 20.0 {
        return Err(format!(
            "total assets/ size {total_mb:.2} MB exceeds 20.00 MB budget"
        ));
    }
    println!(
        "[PASS] F3 Total Asset Budget: assets/ = {total_mb:.2} MB (< 20.00 MB, assets/models/ purged)"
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

pub(crate) fn assert_zero_ui_overlaps(w: u32, h: u32) -> Result<(), String> {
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

