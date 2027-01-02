use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use crate::common::copy_crop_1to1;

use super::bespoke_audit_specs::BESPOKE_AUDIT_SPECS;
use super::bespoke_silent_checks_car::verify_sony_blackpanel_active_cutout_and_hdr;
use super::bespoke_unit_audit_helpers::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case,
    render_bespoke_unit_audit_with_renderer, verify_silent_cutout_pixels,
};

pub fn render_sony_blackpanel_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "car-sony-blackpanel")
        .ok_or_else(|| "missing BespokeAuditSpec for car-sony-blackpanel".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    // Shots 01..=06 (5K FP, 1080p Tune, 1:1 left cross-nav/IR crop, 1:1 FL crop, 5K Bare, 1080p silence).
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-sony-blackpanel")
        .ok_or_else(|| "missing car-sony-blackpanel in PRESET_CATALOG".to_string())?;
    let xrc_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "car-sony-xr-c900")
        .ok_or_else(|| "missing car-sony-xr-c900 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Shot 07: 5120x1440 active frame verifying ice/cyan + warm/crimson FL activity & peak_hdr >= 1.30 + right/skirt crop.
    let (rgba_act, _, deck_act, disp_act, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, false, false, false,
    )?;
    let peak_hdr = renderer.peak_hdr_clean_luminance_in_rect(disp_act)?;
    let (ice_px, warm_px) =
        verify_sony_blackpanel_active_cutout_and_hdr(&rgba_act, 5120, 1440, disp_act, peak_hdr)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_m600_active_5k_5120x1440.png"), 5120, 1440, &rgba_act)?;

    let (cw, ch) = (1320u32, 960u32);
    let rx = ((deck_act[0] + deck_act[2] - cw as f32).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_act[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_act, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("17_crop_1to1_5k_m600_open_dso_and_skirt.png"), cw, ch, &crop_r)?;

    // Shots 08..=11: 1920x1080 ABP Patterns 1 & 2, plus D-BASS/DSO stages.
    let variants: [(&str, &[(&str, f32)]); 4] = [
        ("08_m600_pat1_classic_motion_1080p.png", &[("abp_pattern", 1.0), ("dbass_level", 2.0), ("dso_stage", 2.0)]),
        ("09_m600_pat2_dbass_matrix_1080p.png", &[("abp_pattern", 2.0), ("dbass_level", 3.0), ("dso_stage", 2.0)]),
        ("10_m600_dbass_dso_off_1080p.png", &[("abp_pattern", 0.0), ("dbass_level", 0.0), ("dso_stage", 0.0)]),
        ("11_m600_dbass1_dso1_1080p.png", &[("abp_pattern", 0.0), ("dbass_level", 1.0), ("dso_stage", 1.0)]),
    ];
    for (fname, params) in variants {
        let mut s_v = *spec;
        s_v.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(
            &mut renderer, &mut ui, &s_v, preset_idx, 1920, 1080, 1.0,
            PresentationMode::FrontFaceplate2D, true, false, false,
        )?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
    }

    // Shot 12: 1920x1080 BareSpectrum verifying zero HDR emission in y < 75 (dock_clear_y).
    let (rgba_bare_1080, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 1920, 1080, 1.0,
        PresentationMode::BareSpectrum, true, false, false,
    )?;
    let dock_zone_peak = renderer.peak_hdr_clean_luminance_in_rect([0.0, 0.0, 1920.0, 75.0])?;
    if dock_zone_peak > 1.0e-5 {
        return Err(format!(
            "car-sony-blackpanel BareSpectrum dock_clear_y breach: peak_hdr(y<75)={dock_zone_peak:.5}"
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("12_m600_bare_1080p.png"), 1920, 1080, &rgba_bare_1080)?;

    // Shot 13: 5120x1440 Dual-Bay car-sony-blackpanel | car-sony-xr-c900 + 0-byte VRAM leak check.
    let m600_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(m600_p.tripod, m600_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(m600_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("m600_dual_warm"),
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
    renderer.load_right_preset(xrc_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: m600_p.id.into(), preset_index: preset_idx, preset_title: m600_p.title.into(),
        preset_realm: m600_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
            "Dual-Bay m600|xrc900 VRAM {} > {}",
            tel_dual.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("13_dual_bay_5k_m600_vs_xrc900_5120x1440.png"),
        5120, 1440, &dual_rgba,
    )?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {},
    )?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!(
            "Dual-Bay m600|xrc900 leaked VRAM: before={} after={}",
            tel_single.resident_vram_bytes, tel_after.resident_vram_bytes
        ));
    }

    // Shot 14: 5120x420 F10 compact strip mode.
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    let strip_ui = StudioUiState {
        preset_id: m600_p.id.into(), preset_index: preset_idx, preset_title: m600_p.title.into(),
        preset_realm: m600_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
    SonoraRenderer::save_rgba_png(&out_dir.join("14_m600_f10_strip_5120x420.png"), 5120, 420, &strip_rgba)?;

    // Shot 15: 390x844 mobile portrait layout.
    let (mob_rgba, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 390, 844, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("15_m600_mobile_390x844.png"), 390, 844, &mob_rgba)?;

    // Shot 16: 5120x1440 digital silence verification (silent_px == 0, silent_hdr == 0.0).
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
            "car-sony-blackpanel 5K silent cutout HDR leak: {silent_hdr_5k:.5} > 0.0"
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("16_m600_silent_5k_5120x1440.png"), 5120, 1440, &silent_rgba)?;

    println!(
        "[PASS] Sony CDX-M600 Active Black Panel 17-shot audit | ice={ice_px} warm_crimson={warm_px} peak_hdr={peak_hdr:.3} dock_hdr={dock_zone_peak:.5} silent_5k_px={silent_px_5k} silent_hdr={silent_hdr_5k:.5} dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
