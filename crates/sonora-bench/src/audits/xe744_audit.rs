use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use crate::common::copy_crop_1to1;

use super::bespoke_audit_specs::BESPOKE_AUDIT_SPECS;
use super::bespoke_unit_audit_helpers::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case,
    render_bespoke_unit_audit_with_renderer, verify_silent_cutout_pixels,
};

pub fn render_xe744_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "car-sony-xe744")
        .ok_or_else(|| "missing BespokeAuditSpec for car-sony-xe744".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-sony-xe744")
        .ok_or_else(|| "missing car-sony-xe744 in PRESET_CATALOG".to_string())?;
    let xrc900_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "car-sony-xr-c900")
        .ok_or_else(|| "missing car-sony-xr-c900 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Showcase 07: 5120x2160 single-bay active render (Mode 0: BAR + PEAK HOLD).
    let (rgba_5k21, _, deck_5k21, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("07_xe744_mode0_bar_peak_5k_5120x2160.png"),
        5120,
        2160,
        &rgba_5k21,
    )?;

    // Showcase 08: 1:1 5K crop covering amber micro-keys, 9-band + SUB VFD, & right synthesized rocker.
    let (cw, ch) = (1800u32, (deck_5k21[3].round() as u32).clamp(320, 1400));
    let cx = (deck_5k21[0] + (deck_5k21[2] - cw as f32) * 0.5).round().clamp(0.0, (5120 - cw) as f32) as u32;
    let cy = deck_5k21[1].round().clamp(0.0, (2160 - ch) as f32) as u32;
    let mut crop = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_5k21, 5120, 2160, cx, cy, cw, ch, &mut crop, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("08_crop_1to1_5k_xe744_keys_vfd_rocker.png"),
        cw,
        ch,
        &crop,
    )?;

    // Showcases 09..11: Modes 1..3 (MIRROR HORIZON, FLOATING VALLEY, EQ CURVE + RTA) at 1920x1080.
    for (fname, params) in [
        ("09_xe744_mode1_mirror_1080p.png", &[("disp_pattern", 1.0), ("sub_lpf", 2.0), ("preset_idx", 1.0)][..]),
        ("10_xe744_mode2_valley_1080p.png", &[("disp_pattern", 2.0), ("sub_lpf", 3.0), ("preset_idx", 2.0)][..]),
        ("11_xe744_mode3_eq_curve_rta_1080p.png", &[("disp_pattern", 3.0), ("sub_lpf", 1.0), ("preset_idx", 3.0)][..]),
    ] {
        let mut s_copy = *spec;
        s_copy.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(
            &mut renderer, &mut ui, &s_copy, preset_idx, 1920, 1080, 1.0,
            PresentationMode::FrontFaceplate2D, true, false, false,
        )?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
    }

    // Showcase 12: 5120x2160 Dual-Bay stack car-sony-xe744 | car-sony-xr-c900 + 0B leak check.
    let xe_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(xe_p.tripod, xe_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(xe_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("xe744_dual_warm"),
        size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(5120, 2160, &cam, &snap, |_, _, _, _, _, _, _| {})?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(xrc900_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: xe_p.id.into(), preset_index: preset_idx, preset_title: xe_p.title.into(),
        preset_realm: xe_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(
        5120, 2160, &cam, &snap,
        |dev, q, enc, tgt, bg, tw, th| {
            ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
        },
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("12_dual_bay_5k_xe744_vs_xrc900_5120x2160.png"),
        5120,
        2160,
        &dual_rgba,
    )?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 2160, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!(
            "Dual-Bay xe744|xrc900 leaked VRAM: before={} after={}",
            tel_single.resident_vram_bytes, tel_after.resident_vram_bytes
        ));
    }

    // Showcase 13: 5120x420 F10 compact dock Strip Mode render.
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    let strip_ui = StudioUiState {
        preset_id: xe_p.id.into(), preset_index: preset_idx, preset_title: xe_p.title.into(),
        preset_realm: xe_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
    SonoraRenderer::save_rgba_png(&out_dir.join("13_xe744_f10_strip_5120x420.png"), 5120, 420, &strip_rgba)?;

    // Showcase 14: 390x844 compact mobile viewport render verifying zero overlap.
    let (mob_rgba, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 390, 844, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("14_xe744_mobile_390x844.png"), 390, 844, &mob_rgba)?;

    // Showcase 15: 5120x2160 pure digital silence render verified for 0 lit VFD pixels.
    let (silent_rgba, _, _, disp_silent, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_px_5k = verify_silent_cutout_pixels(spec, &silent_rgba, 5120, 2160, disp_silent)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("15_xe744_silent_5k_5120x2160.png"), 5120, 2160, &silent_rgba)?;

    println!(
        "[PASS] Dual-Bay 5K21 Sony car stack xe744|xrc900 | dual_vram={:.1}/{:.1}MB leak=0B silent_5k_px={silent_px_5k}",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
