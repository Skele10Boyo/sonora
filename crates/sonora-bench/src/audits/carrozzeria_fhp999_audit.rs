use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use super::bespoke_audit_specs::BESPOKE_AUDIT_SPECS;
use super::bespoke_silent_checks_car::verify_carrozzeria_active_cutout_and_hdr;
use super::bespoke_unit_audit_helpers::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case,
    render_bespoke_unit_audit_with_renderer, verify_silent_cutout_pixels,
};

pub fn render_carrozzeria_fhp999_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "car-pioneer-carrozzeria")
        .ok_or_else(|| "missing BespokeAuditSpec for car-pioneer-carrozzeria".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    // Shots 01..=06 (5K FP, 1080p Tune, 1:1 brow & VFD crops, 5K Bare, 1080p silence).
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-pioneer-carrozzeria")
        .ok_or_else(|| "missing car-pioneer-carrozzeria in PRESET_CATALOG".to_string())?;
    let p99_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "car-pioneer-p99rs")
        .ok_or_else(|| "missing car-pioneer-p99rs in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Shot 07: 5120x1440 active frame verifying cyan + amber bars, floor reflection, and HDR >= 1.25.
    let (rgba_act, _, _, disp_act, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, false, false, false,
    )?;
    let peak_hdr = renderer.peak_hdr_clean_luminance_in_rect(disp_act)?;
    let (cyan_px, amber_px, floor_px) =
        verify_carrozzeria_active_cutout_and_hdr(&rgba_act, 5120, 1440, disp_act, peak_hdr)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("07_fhp999_active_5k_5120x1440.png"),
        5120,
        1440,
        &rgba_act,
    )?;

    // Shot 08: 1920x1080 Mode 0, SFC = JAZZ (1).
    let mut s_jazz = *spec;
    s_jazz.audit_params = &[
        ("theater_mode", 0.0),
        ("sfc_mode", 1.0),
        ("oel_dimmer", 1.00),
    ];
    let (rgba_jazz, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_jazz, preset_idx, 1920, 1080, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("08_fhp999_sfc_jazz_1080p.png"), 1920, 1080, &rgba_jazz)?;

    // Shot 09: 1920x1080 Mode 0, SFC = CLUB (2).
    let mut s_club = *spec;
    s_club.audit_params = &[
        ("theater_mode", 0.0),
        ("sfc_mode", 2.0),
        ("oel_dimmer", 1.00),
    ];
    let (rgba_club, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_club, preset_idx, 1920, 1080, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("09_fhp999_sfc_club_1080p.png"), 1920, 1080, &rgba_club)?;

    // Shot 10: 1920x1080 Theater Mode 1 (Dual-Slope Prism RTA).
    let mut s_m1 = *spec;
    s_m1.audit_params = &[
        ("theater_mode", 1.0),
        ("sfc_mode", 0.0),
        ("oel_dimmer", 1.00),
    ];
    let (rgba_m1, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_m1, preset_idx, 1920, 1080, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("10_fhp999_theater1_prism_1080p.png"),
        1920,
        1080,
        &rgba_m1,
    )?;

    // Shot 11: 1920x1080 Theater Mode 2 (SFC Studio Horizon).
    let mut s_m2 = *spec;
    s_m2.audit_params = &[
        ("theater_mode", 2.0),
        ("sfc_mode", 2.0),
        ("oel_dimmer", 1.05),
    ];
    let (rgba_m2, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_m2, preset_idx, 1920, 1080, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("11_fhp999_theater2_horizon_1080p.png"),
        1920,
        1080,
        &rgba_m2,
    )?;

    // Shot 12: 1920x1080 BareSpectrum verifying zero HDR emission in y < 76 (dock_clear_y).
    let (rgba_bare_1080, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 1920, 1080, 1.0,
        PresentationMode::BareSpectrum, true, false, false,
    )?;
    let dock_zone_peak = renderer.peak_hdr_clean_luminance_in_rect([0.0, 0.0, 1920.0, 75.0])?;
    if dock_zone_peak > 1.0e-5 {
        return Err(format!(
            "car-pioneer-carrozzeria BareSpectrum dock_clear_y breach: peak_hdr(y<75)={dock_zone_peak:.5}"
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("12_fhp999_bare_1080p.png"),
        1920,
        1080,
        &rgba_bare_1080,
    )?;

    // Shot 13: 5120x1440 Dual-Bay car-pioneer-carrozzeria | car-pioneer-p99rs + 0-byte VRAM check.
    let fhp_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(fhp_p.tripod, fhp_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(fhp_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("fhp999_dual_warm"),
        size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {},
    )?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(p99_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: fhp_p.id.into(), preset_index: preset_idx, preset_title: fhp_p.title.into(),
        preset_realm: fhp_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 1440, &cam, &snap,
        |dev, q, enc, tgt, bg, tw, th| {
            ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
        },
    )?;
    if tel_dual.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "Dual-Bay fhp999|p99rs VRAM {} > {}",
            tel_dual.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("13_dual_bay_5k_fhp999_vs_p99rs_5120x1440.png"),
        5120,
        1440,
        &dual_rgba,
    )?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {},
    )?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!(
            "Dual-Bay fhp999|p99rs leaked VRAM: before={} after={}",
            tel_single.resident_vram_bytes, tel_after.resident_vram_bytes
        ));
    }

    // Shot 14: 5120x420 F10 compact strip mode.
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    let strip_ui = StudioUiState {
        preset_id: fhp_p.id.into(), preset_index: preset_idx, preset_title: fhp_p.title.into(),
        preset_realm: fhp_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true,
        strip_mode_active: true, compact_strip_auto_hide: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (strip_rgba, _) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 420, &cam, &snap,
        |dev, q, enc, tgt, bg, tw, th| {
            ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &strip_ui, &snap);
        },
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("14_fhp999_f10_strip_5120x420.png"), 5120, 420, &strip_rgba)?;

    // Shot 15: 390x844 mobile portrait layout.
    let (mob_rgba, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 390, 844, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("15_fhp999_mobile_390x844.png"), 390, 844, &mob_rgba)?;

    // Shot 16: 5120x1440 digital silence verification (silent_px == 0, peak_hdr == 0.0).
    let (silent_rgba, _, _, disp_silent, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_px_5k = verify_silent_cutout_pixels(spec, &silent_rgba, 5120, 1440, disp_silent)?;
    let silent_inset = 10.0_f32;
    let silent_inner = [
        disp_silent[0] + silent_inset,
        disp_silent[1] + silent_inset,
        (disp_silent[2] - silent_inset * 2.0).max(1.0),
        (disp_silent[3] - silent_inset * 2.0).max(1.0),
    ];
    let silent_hdr_5k = renderer.peak_hdr_clean_luminance_in_rect(silent_inner)?;
    if silent_hdr_5k > 0.0 {
        return Err(format!(
            "car-pioneer-carrozzeria 5K silent cutout HDR leak: {silent_hdr_5k:.5} > 0.0"
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("16_fhp999_silent_5k_5120x1440.png"), 5120, 1440, &silent_rgba)?;

    println!(
        "[PASS] Carrozzeria FH-P999MDR 16-shot audit | cyan={cyan_px} amber={amber_px} floor={floor_px} peak_hdr={peak_hdr:.3} dock_hdr={dock_zone_peak:.5} silent_5k_px={silent_px_5k} silent_hdr={silent_hdr_5k:.5} dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
