use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, PresentationMode, TestSignalMode, TripodOrbitCamera,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    FrameTelemetry, QualityProfile, SonoraRenderer, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{dock_faceplate_offset_px, StudioUiOverlay, StudioUiState};

use crate::common::{copy_crop_1to1, max_snapshot_silence_residue, SAMPLE_RATE};

pub use super::bespoke_audit_specs::{BespokeAuditSpec, SilentAuditCheck, BESPOKE_AUDIT_SPECS};

pub(super) fn pump_audit_audio(
    renderer: &mut SonoraRenderer,
    dummy_view: &wgpu::TextureView,
    w: u32,
    h: u32,
    cam: &TripodOrbitCamera,
    rng_seed: u32,
    silent_case: bool,
) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut stereo_buf = vec![[0.0_f32; 2]; 800];
    let silence_buf = vec![[0.0_f32; 2]; 800];
    let mut snap = rx.read().clone();
    let freqs: [f32; 16] = [
        31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0,
        8000.0, 10000.0, 12500.0, 16000.0,
    ];
    let (mut phase_idx, mut rng_state, mut lp_l, mut lp_r) = (0usize, rng_seed, 0.0_f32, 0.0_f32);
    let tau = std::f32::consts::TAU;

    for frame_i in 0..34usize {
        let env = if frame_i < 16 { 0.94_f32 } else if frame_i < 24 { 0.72 } else { 0.58 };
        for f in &mut stereo_buf {
            let t = phase_idx as f32 / SAMPLE_RATE as f32;
            rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
            lp_l += 0.14 * (n_raw - lp_l);
            lp_r += 0.14 * (-n_raw * 0.90 - lp_r);
            let (mut l, mut r) = (lp_l * 0.06, lp_r * 0.06);
            for (bi, &fq) in freqs.iter().enumerate() {
                let amp = (0.14 - bi as f32 * 0.0045).max(0.032)
                    * (0.76 + 0.24 * (bi as f32 * 0.87 + frame_i as f32 * 0.23).sin());
                let ph = tau * fq * t;
                l += ph.sin() * amp;
                r += (ph + 0.35).sin() * amp * (0.90 + 0.10 * (bi as f32 * 0.6).cos());
            }
            f[0] = (l * env).clamp(-0.98, 0.98);
            f[1] = (r * env).clamp(-0.98, 0.98);
            phase_idx += 1;
        }
        analyzer.process_stereo_frames(&stereo_buf);
        snap = rx.read().clone();
        let _ = renderer.render_to_view(dummy_view, w, h, cam, &snap, |_, _, _, _, _, _| {});
    }

    if silent_case {
        for _ in 0..95 {
            analyzer.process_stereo_frames(&silence_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(dummy_view, w, h, cam, &snap, |_, _, _, _, _, _| {});
        }
    }
    snap
}

pub(super) use super::bespoke_silent_checks::verify_silent_cutout_pixels;

#[allow(clippy::too_many_arguments)]
pub(super) fn render_bespoke_case(
    renderer: &mut SonoraRenderer,
    ui: &mut StudioUiOverlay,
    spec: &BespokeAuditSpec,
    preset_idx: usize,
    w: u32, h: u32, dpi: f32,
    mode: PresentationMode,
    show_dock: bool, tune_open: bool, silent_case: bool,
) -> Result<(Vec<u8>, FrameTelemetry, [f32; 4], [f32; 4], (u32, u32)), String> {
    let preset = &PRESET_CATALOG[preset_idx];
    let eff_mode = preset.effective_presentation_mode(mode);
    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
    let (warm_w, warm_h) = (w.min(640), h.min(360));
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("audit_bespoke_warmup_target"),
        size: wgpu::Extent3d { width: warm_w, height: warm_h, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.unload_preset();
    renderer.presentation_mode = eff_mode;
    let bar_op = if show_dock { 1.0 } else { 0.0 };
    let top_inset = dock_faceplate_offset_px(dpi, bar_op);
    renderer.top_bar_inset_px = top_inset;
    renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
    renderer.hovered_fp_knob = -1;
    renderer.hovered_fp_btn = -1;
    renderer.set_backdrop_blur_active(show_dock || tune_open);
    renderer.load_preset(preset)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params { fp.configure_audit_param(k, v); }
    }

    let snap = pump_audit_audio(renderer, &dummy_view, warm_w, warm_h, &cam, spec.rng_seed, silent_case);
    if silent_case {
        let max_res = max_snapshot_silence_residue(&snap);
        if max_res >= 1.0e-4 {
            return Err(format!("{} silent audit: snapshot residue {max_res:.3e} >= 1e-4", spec.preset_id));
        }
    }

    let ui_state = StudioUiState {
        preset_id: preset.id.into(), preset_index: preset_idx, preset_title: preset.title.into(),
        preset_realm: preset.realm, presentation_mode: eff_mode,
        has_physical_faceplate: preset.has_physical_faceplate,
        has_bespoke_faceplate: preset.has_bespoke_faceplate,
        top_bar_pinned: show_dock, dpi_scale: dpi,
        audio_device_label: "System Audio (Windows Default Output)".into(),
        audio_sources: vec!["System Audio (Windows Default Output)".to_string(), "[Loopback] Speakers (Realtek Audio)".to_string()],
        audio_active_source_idx: 0,
        audio_live_dbfs: if silent_case { -120.0 } else { snap.true_peak_dbfs.clamp(-96.0, 6.0) },
        audio_live_level_01: if silent_case { 0.0 } else { ((snap.true_peak_dbfs + 60.0) / 60.0).clamp(0.0, 1.0) },
        audio_stream_active: !silent_case,
        test_signal_mode: if silent_case { TestSignalMode::Off } else { TestSignalMode::MusicPulse },
        input_gain_db: 0.0, bar_opacity: bar_op, tuning_open: tune_open,
        tuning_params: spec.mock_params.iter().map(|(l, v, n)| (l.to_string(), v.to_string(), *n)).collect(),
        dsp_bypass: true,
        ..StudioUiState::default()
    };

    let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
        w, h, &cam, &snap,
        |dev, queue, enc, target, backdrop, tw, th| {
            if show_dock || tune_open {
                ui.render_with_backdrop(dev, queue, enc, target, backdrop, tw, th, &ui_state, &snap);
            }
        },
    )?;

    let (deck_rect, cutout_rect, silk_dims) = renderer
        .active_faceplate
        .as_ref()
        .map(|fp| (fp.deck_rect(w, h, top_inset, eff_mode), fp.display_cutout_rect(w, h, top_inset), fp.silk_dimensions()))
        .unwrap_or(([0.0; 4], [0.0; 4], (0, 0)));
    Ok((rgba, tel, deck_rect, cutout_rect, silk_dims))
}

pub fn render_bespoke_unit_audit_with_renderer(
    renderer: &mut SonoraRenderer,
    ui: &mut StudioUiOverlay,
    spec: &BespokeAuditSpec,
) -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new(spec.out_dir);
    std::fs::create_dir_all(out_dir).map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == spec.preset_id)
        .ok_or_else(|| format!("missing {} in PRESET_CATALOG", spec.preset_id))?;

    let (rgba_5k, tel_5k, deck_5k, disp_5k, silk_5k) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    let exp_silk = (deck_5k[2].round() as u32, deck_5k[3].round() as u32);
    if silk_5k != exp_silk {
        return Err(format!("{} 5K silkscreen mismatch: got {silk_5k:?}, expected {exp_silk:?}", spec.preset_id));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("{} 5K resident VRAM {} > {}", spec.preset_id, tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_5k), 5120, 1440, &rgba_5k)?;

    let (crop_w, crop_h) = (1000u32, 560u32);
    let hdr_x = (deck_5k[0].round() as i32).clamp(0, (5120 - crop_w) as i32) as u32;
    let hdr_y = (deck_5k[1].round() as i32).clamp(0, (1440 - crop_h) as i32) as u32;
    let mut crop_hdr = vec![0u8; (crop_w * crop_h * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, hdr_x, hdr_y, crop_w, crop_h, &mut crop_hdr, crop_w, crop_h, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_crop_header), crop_w, crop_h, &crop_hdr)?;

    let disp_x = ((disp_5k[0] + disp_5k[2] * 0.5 - crop_w as f32 * 0.5).round() as i32).clamp(0, (5120 - crop_w) as i32) as u32;
    let disp_y = ((disp_5k[1] + disp_5k[3] * 0.5 - crop_h as f32 * 0.5).round() as i32).clamp(0, (1440 - crop_h) as i32) as u32;
    let mut crop_disp = vec![0u8; (crop_w * crop_h * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, disp_x, disp_y, crop_w, crop_h, &mut crop_disp, crop_w, crop_h, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_crop_display), crop_w, crop_h, &crop_disp)?;

    let (rgba_1080, _, _, _, _) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, true, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_1080_tune), 1920, 1080, &rgba_1080)?;

    let (rgba_bare, tel_bare, _, _, silk_bare) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::BareSpectrum, true, false, false,
    )?;
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("{} 5K bare resident VRAM {} > {}", spec.preset_id, tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_bare_5k), 5120, 1440, &rgba_bare)?;

    let (rgba_silent, _, _, disp_silent, _) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_px = verify_silent_cutout_pixels(spec, &rgba_silent, 1920, 1080, disp_silent)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_silent_1080), 1920, 1080, &rgba_silent)?;

    println!(
        "[PASS] {} ({}) | 5K silk={silk_5k:?} bare_silk={silk_bare:?} active_vram={:.2}/{:.1}MB total_vram={:.1}/{:.1}MB silent_px={silent_px} ({:.2}s)",
        spec.label, spec.preset_id,
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        t0.elapsed().as_secs_f64(),
    );
    Ok(())
}

pub(super) fn new_audit_renderer() -> Result<(SonoraRenderer, StudioUiOverlay), String> {
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    Ok((renderer, ui))
}

pub(super) fn run_single_spec(preset_id: &str) -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == preset_id)
        .ok_or_else(|| format!("missing BespokeAuditSpec for {preset_id}"))?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)
}

pub fn render_all_bespoke_units_audit() -> Result<(), String> {
    let t0 = Instant::now();
    let (mut renderer, mut ui) = new_audit_renderer()?;
    if renderer.device.limits().max_texture_dimension_2d < 8192 {
        return Err("device max_texture_dimension_2d < 8192".into());
    }
    for spec in BESPOKE_AUDIT_SPECS {
        render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    }
    println!("[PASS] All {} bespoke 2.5D hardware unit 5K audits completed in {:.2}s", BESPOKE_AUDIT_SPECS.len(), t0.elapsed().as_secs_f64());
    Ok(())
}
