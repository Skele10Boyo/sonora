use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::faceplates::faceplate_alpine_7909::Alpine7909Layout;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use crate::common::copy_crop_1to1;

use super::bespoke_audit_specs::BESPOKE_AUDIT_SPECS;
use super::bespoke_silent_checks_car::verify_alpine_7909_active_cutout_and_hdr;
use super::bespoke_unit_audit_helpers::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case,
    render_bespoke_unit_audit_with_renderer, verify_silent_cutout_pixels,
};

pub fn render_alpine_7909_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "car-alpine-7909")
        .ok_or_else(|| "missing BespokeAuditSpec for car-alpine-7909".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    // Shots 01..=06 (5K FP, 1080p Tune, 1:1 header crop, 1:1 3347 VFD crop, 5K Bare, 1080p silence).
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-alpine-7909")
        .ok_or_else(|| "missing car-alpine-7909 in PRESET_CATALOG".to_string())?;
    let a3331_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "car-alpine-3331")
        .ok_or_else(|| "missing car-alpine-3331 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Shot 07: 5120x1440 active frame verifying dual-window emerald/amber activity & peak_hdr >= 1.35.
    let (rgba_act, _, deck_act, disp_act, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, false, false, false,
    )?;
    let upper_act = Alpine7909Layout::upper_from_lower_cutout(disp_act);
    let peak_hdr = renderer.peak_hdr_clean_luminance_in_rect(disp_act)?;
    let (emerald_px, amber_px, up_emerald_px) = verify_alpine_7909_active_cutout_and_hdr(
        &rgba_act, 5120, 1440, disp_act, upper_act, peak_hdr,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_a7909_active_5k_5120x1440.png"), 5120, 1440, &rgba_act)?;

    // Shot 17: 1:1 5K crop centered on the upper 7909J VFD & 6 translucent emerald chiclets.
    let (ucw, uch) = (1360u32, 560u32);
    let ux = ((upper_act[0] + upper_act[2] * 0.5 - ucw as f32 * 0.5).round() as i32)
        .clamp(0, (5120 - ucw) as i32) as u32;
    let uy = ((upper_act[1] - 60.0).round() as i32).clamp(0, (1440 - uch) as i32) as u32;
    let mut crop_u = vec![0u8; (ucw * uch * 4) as usize];
    copy_crop_1to1(&rgba_act, 5120, 1440, ux, uy, ucw, uch, &mut crop_u, ucw, uch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("17_crop_1to1_5k_a7909_upper_vfd_and_chiclets.png"), ucw, uch, &crop_u)?;

    // Shot 18: 1:1 5K crop of right-side 3347 brow silkscreen, BAND/LEVEL keys, & M1..M4 keys.
    let (rcw, rch) = (1320u32, 960u32);
    let rx = ((deck_act[0] + deck_act[2] - rcw as f32).round() as i32)
        .clamp(0, (5120 - rcw) as i32) as u32;
    let ry = (deck_act[1].round() as i32).clamp(0, (1440 - rch) as i32) as u32;
    let mut crop_r = vec![0u8; (rcw * rch * 4) as usize];
    copy_crop_1to1(&rgba_act, 5120, 1440, rx, ry, rcw, rch, &mut crop_r, rcw, rch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("18_crop_1to1_5k_a7909_brow_and_mem.png"), rcw, rch, &crop_r)?;

    // Shots 08..=11: 1920x1080 variants covering Analyzer Modes 1 & 2 and all S.F.C. venues (0, 2, 3, 4).
    let variants: [(&str, &[(&str, f32)]); 4] = [
        ("08_a7909_mode1_lr_split_club_1080p.png", &[("a7909_sfc_venue", 2.0), ("a7909_disp_mode", 1.0), ("a7909_blackout_dim", 1.0)]),
        ("09_a7909_mode2_node_matrix_studio_1080p.png", &[("a7909_sfc_venue", 3.0), ("a7909_disp_mode", 2.0), ("a7909_blackout_dim", 1.0)]),
        ("10_a7909_cds_bypass_1080p.png", &[("a7909_sfc_venue", 0.0), ("a7909_disp_mode", 0.0), ("a7909_blackout_dim", 1.0)]),
        ("11_a7909_stadium_bright_1080p.png", &[("a7909_sfc_venue", 4.0), ("a7909_disp_mode", 0.0), ("a7909_blackout_dim", 1.25)]),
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
            "car-alpine-7909 BareSpectrum dock_clear_y breach: peak_hdr(y<75)={dock_zone_peak:.5}"
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("12_a7909_bare_1080p.png"), 1920, 1080, &rgba_bare_1080)?;

    // Verify 5K BareSpectrum dock_clear_y too (overwrite check only; Shot 05 already saved).
    let _ = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::BareSpectrum, true, false, false,
    )?;
    let dock_zone_5k = renderer.peak_hdr_clean_luminance_in_rect([0.0, 0.0, 5120.0, 75.0])?;
    if dock_zone_5k > 1.0e-5 {
        return Err(format!(
            "car-alpine-7909 5K BareSpectrum dock_clear_y breach: peak_hdr(y<75)={dock_zone_5k:.5}"
        ));
    }

    // Shot 13: 5120x1440 Dual-Bay car-alpine-7909 | car-alpine-3331 + 0-byte VRAM leak check.
    let a7909_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(a7909_p.tripod, a7909_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(a7909_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("a7909_dual_warm"),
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
    renderer.load_right_preset(a3331_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: a7909_p.id.into(), preset_index: preset_idx, preset_title: a7909_p.title.into(),
        preset_realm: a7909_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
            "Dual-Bay a7909|a3331 VRAM {} > {}",
            tel_dual.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("13_dual_bay_5k_a7909_vs_a3331_5120x1440.png"),
        5120, 1440, &dual_rgba,
    )?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {},
    )?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!(
            "Dual-Bay a7909|a3331 leaked VRAM: before={} after={}",
            tel_single.resident_vram_bytes, tel_after.resident_vram_bytes
        ));
    }

    // Shot 14: 5120x420 F10 compact strip mode.
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    let strip_ui = StudioUiState {
        preset_id: a7909_p.id.into(), preset_index: preset_idx, preset_title: a7909_p.title.into(),
        preset_realm: a7909_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
    SonoraRenderer::save_rgba_png(&out_dir.join("14_a7909_f10_strip_5120x420.png"), 5120, 420, &strip_rgba)?;

    // Shot 15: 390x844 mobile portrait layout.
    let (mob_rgba, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 390, 844, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("15_a7909_mobile_390x844.png"), 390, 844, &mob_rgba)?;

    // Shot 16: 5120x1440 digital silence verification across BOTH upper 7909J and lower 3347 windows.
    let (silent_rgba, _, _, disp_silent, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_px_5k = verify_silent_cutout_pixels(spec, &silent_rgba, 5120, 1440, disp_silent)?;
    let lo_inset = 10.0_f32;
    let lo_inner = [
        disp_silent[0] + lo_inset,
        disp_silent[1] + lo_inset,
        (disp_silent[2] - lo_inset * 2.0).max(1.0),
        (disp_silent[3] - lo_inset * 2.0).max(1.0),
    ];
    let silent_hdr_lo = renderer.peak_hdr_clean_luminance_in_rect(lo_inner)?;
    let upper_silent = Alpine7909Layout::upper_from_lower_cutout(disp_silent);
    let up_inset = 6.0_f32;
    let up_inner = [
        upper_silent[0] + up_inset,
        upper_silent[1] + up_inset,
        (upper_silent[2] - up_inset * 2.0).max(1.0),
        (upper_silent[3] - up_inset * 2.0).max(1.0),
    ];
    let silent_hdr_up = renderer.peak_hdr_clean_luminance_in_rect(up_inner)?;
    if silent_hdr_lo > 0.0 || silent_hdr_up > 0.0 {
        return Err(format!(
            "car-alpine-7909 5K silent cutout HDR leak: lower={silent_hdr_lo:.5} upper={silent_hdr_up:.5}"
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("16_a7909_silent_5k_5120x1440.png"), 5120, 1440, &silent_rgba)?;

    println!(
        "[PASS] 1990 Alpine Juba 7909J + 3347 Twin-DIN 18-shot audit | emerald={emerald_px} amber={amber_px} up_emerald={up_emerald_px} peak_hdr={peak_hdr:.3} dock_hdr_1080={dock_zone_peak:.5} dock_hdr_5k={dock_zone_5k:.5} silent_5k_px={silent_px_5k} silent_hdr_lo={silent_hdr_lo:.5} silent_hdr_up={silent_hdr_up:.5} dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
