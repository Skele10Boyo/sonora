use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use crate::common::copy_crop_1to1;

use super::bespoke_audit_specs::{BespokeAuditSpec, BESPOKE_AUDIT_SPECS};
use super::bespoke_unit_audit_helpers::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case,
    render_bespoke_unit_audit_with_renderer, verify_silent_cutout_pixels,
};

pub fn render_up897_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "sony-up897-thermal")
        .ok_or_else(|| "missing BespokeAuditSpec for sony-up897-thermal".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "sony-up897-thermal")
        .ok_or_else(|| "missing sony-up897-thermal in PRESET_CATALOG".to_string())?;
    let dn60_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "klark-dn60-rt60")
        .ok_or_else(|| "missing klark-dn60-rt60 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Showcase 07: 5120x2160 single-bay active UPP-110HG Paper mode.
    let (rgba_paper, _, deck_5k21, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("07_up897_paper_5k_5120x2160.png"),
        5120,
        2160,
        &rgba_paper,
    )?;

    // Showcase 08: 5120x2160 single-bay active Blue-Base Radiology Film mode.
    let film_params: &[(&str, f32)] = &[
        ("power_on", 1.0),
        ("polarity", 1.0),
        ("char_contrast", 1.35),
        ("scroll_rate", 1.00),
        ("bright_trim", 1.00),
        ("freeze_copy", 0.0),
        ("print_pulse", 0.65),
    ];
    let film_spec = BespokeAuditSpec {
        audit_params: film_params,
        ..*spec
    };
    let (rgba_film, _, _, disp_film, _) = render_bespoke_case(
        &mut renderer, &mut ui, &film_spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("08_up897_film_5k_5120x2160.png"),
        5120,
        2160,
        &rgba_film,
    )?;

    // Showcase 09: 1:1 5K right-side crop (POWER, LEDs, ice-green LCD, JOG/CONTR/BRIGHT, OPEN/FEED/COPY/PRINT, tear bar edge).
    let deck_h = (deck_5k21[3].round() as u32).clamp(400, 1900);
    let (rw, rh) = (1500u32, deck_h);
    let rx = ((deck_5k21[0] + deck_5k21[2] - rw as f32).round() as i32).clamp(0, (5120 - rw) as i32) as u32;
    let ry = (deck_5k21[1].round() as i32).clamp(0, (2160 - rh) as i32) as u32;
    let mut crop_r = vec![0u8; (rw * rh * 4) as usize];
    copy_crop_1to1(&rgba_paper, 5120, 2160, rx, ry, rw, rh, &mut crop_r, rw, rh, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("09_crop_1to1_5k_up897_controls_lcd_tearbar.png"),
        rw,
        rh,
        &crop_r,
    )?;

    // Showcase 10: 5120x2160 Dual-Bay clinical stack: sony-up897-thermal | klark-dn60-rt60 + 0B VRAM leak check.
    let up_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(up_p.tripod, up_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(up_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("up897_dual_warm"),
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
    renderer.load_right_preset(dn60_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: up_p.id.into(), preset_index: preset_idx, preset_title: up_p.title.into(),
        preset_realm: up_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
        &out_dir.join("10_dual_bay_5k_up897_vs_klark_dn60_5120x2160.png"),
        5120,
        2160,
        &dual_rgba,
    )?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 2160, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!(
            "Dual-Bay up897|klark-dn60 leaked VRAM: before={} after={}",
            tel_single.resident_vram_bytes, tel_after.resident_vram_bytes
        ));
    }

    // Showcase 11: 5120x420 F10 compact dock Strip Mode render.
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    let strip_ui = StudioUiState {
        preset_id: up_p.id.into(), preset_index: preset_idx, preset_title: up_p.title.into(),
        preset_realm: up_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
    SonoraRenderer::save_rgba_png(&out_dir.join("11_up897_f10_strip_5120x420.png"), 5120, 420, &strip_rgba)?;

    // Showcase 12: 5120x2160 pure digital silence render verified for both Paper and Film modes.
    let (silent_paper_rgba, _, _, disp_silent_p, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_paper_px = verify_silent_cutout_pixels(spec, &silent_paper_rgba, 5120, 2160, disp_silent_p)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("12_up897_silent_paper_5k_5120x2160.png"), 5120, 2160, &silent_paper_rgba)?;

    let film_silent_spec = BespokeAuditSpec {
        audit_params: &[("power_on", 1.0), ("polarity", 1.0), ("print_pulse", 0.0)],
        ..*spec
    };
    let (silent_film_rgba, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &film_silent_spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_film_px = verify_silent_cutout_pixels(&film_silent_spec, &silent_film_rgba, 5120, 2160, disp_film)?;
    if silent_paper_px != 0 || silent_film_px != 0 {
        return Err(format!(
            "UP-897MD 5K silence check failed: paper_bad={silent_paper_px}, film_bad={silent_film_px}"
        ));
    }

    println!(
        "[PASS] Dual-Bay 5K21 clinical stack up897|klark-dn60 | dual_vram={:.1}/{:.1}MB leak=0B silent_paper_5k={silent_paper_px} silent_film_5k={silent_film_px}",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
