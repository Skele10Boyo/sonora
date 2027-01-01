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

pub fn render_rolly_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "sony-rolly-kinetic")
        .ok_or_else(|| "missing BespokeAuditSpec for sony-rolly-kinetic".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "sony-rolly-kinetic")
        .ok_or_else(|| "missing sony-rolly-kinetic in PRESET_CATALOG".to_string())?;
    let mhc99_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "hw-sony-mhc-99es")
        .ok_or_else(|| "missing hw-sony-mhc-99es in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Showcase 07: 5120x2160 active Cold White palette with open servo wings.
    let (rgba_white, _, deck_5k21, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("07_rolly_white_5k_5120x2160.png"),
        5120,
        2160,
        &rgba_white,
    )?;

    // Showcase 08: 5120x2160 active Cyan-Violet palette with high wing gain.
    let cv_params: &[(&str, f32)] = &[
        ("power_on", 1.0),
        ("oel_palette", 1.0),
        ("wing_gain", 1.65),
        ("ring_focus", 0.65),
        ("wing_hold", 0.0),
        ("bt_stream_usb", 1.0),
        ("dimmer_idx", 0.0),
    ];
    let cv_spec = BespokeAuditSpec {
        audit_params: cv_params,
        ..*spec
    };
    let (rgba_cv, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &cv_spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("08_rolly_cyan_violet_5k_5120x2160.png"),
        5120,
        2160,
        &rgba_cv,
    )?;

    // Showcase 09: 5120x2160 active Warm Gold palette with high ring focus.
    let wg_params: &[(&str, f32)] = &[
        ("power_on", 1.0),
        ("oel_palette", 2.0),
        ("wing_gain", 1.45),
        ("ring_focus", 0.85),
        ("wing_hold", 0.0),
        ("bt_stream_usb", 0.0),
        ("dimmer_idx", 0.0),
    ];
    let wg_spec = BespokeAuditSpec {
        audit_params: wg_params,
        ..*spec
    };
    let (rgba_wg, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &wg_spec, preset_idx, 5120, 2160, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("09_rolly_warm_gold_5k_5120x2160.png"),
        5120,
        2160,
        &rgba_wg,
    )?;

    // Showcase 10: 1:1 5K crop of pearl ovoid, open servo wings, 20mm grilles & cradle brow decals.
    let (cw, ch) = (2400u32, 1080u32);
    let cx = ((deck_5k21[0] + (deck_5k21[2] - cw as f32) * 0.5).round() as i32)
        .clamp(0, (5120 - cw) as i32) as u32;
    let cy = (deck_5k21[1].round() as i32).clamp(0, (2160 - ch) as i32) as u32;
    let mut crop_ovoid = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_white, 5120, 2160, cx, cy, cw, ch, &mut crop_ovoid, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("10_crop_1to1_5k_rolly_ovoid_wings_decals.png"),
        cw,
        ch,
        &crop_ovoid,
    )?;

    // Showcase 11: 5120x2160 Dual-Bay Sony compact stack: sony-rolly-kinetic | hw-sony-mhc-99es.
    let rolly_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(rolly_p.tripod, rolly_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(rolly_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("rolly_dual_warm"),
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
    renderer.load_right_preset(mhc99_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: rolly_p.id.into(), preset_index: preset_idx, preset_title: rolly_p.title.into(),
        preset_realm: rolly_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
        &out_dir.join("11_dual_bay_5k_rolly_vs_mhc99es_5120x2160.png"),
        5120,
        2160,
        &dual_rgba,
    )?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 2160, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!(
            "Dual-Bay rolly|mhc99es leaked VRAM: before={} after={}",
            tel_single.resident_vram_bytes, tel_after.resident_vram_bytes
        ));
    }

    // Showcase 12: 5120x420 F10 compact dock Strip Mode render.
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    let strip_ui = StudioUiState {
        preset_id: rolly_p.id.into(), preset_index: preset_idx, preset_title: rolly_p.title.into(),
        preset_realm: rolly_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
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
    SonoraRenderer::save_rgba_png(&out_dir.join("12_rolly_f10_strip_5120x420.png"), 5120, 420, &strip_rgba)?;

    // Showcase 13: 5120x2160 pure digital silence verified across all 3 OEL palettes.
    let mut bad_total = 0usize;
    const SILENT_CASES: [(&[(&str, f32)], bool); 3] = [
        (&[("power_on", 1.0), ("oel_palette", 0.0), ("wing_hold", 0.0)], true),
        (&[("power_on", 1.0), ("oel_palette", 1.0), ("wing_hold", 0.0)], false),
        (&[("power_on", 1.0), ("oel_palette", 2.0), ("wing_hold", 0.0)], false),
    ];
    for (s_params, save) in SILENT_CASES {
        let s_spec = BespokeAuditSpec {
            audit_params: s_params,
            ..*spec
        };
        let (sil_rgba, _, _, disp_sil, _) = render_bespoke_case(
            &mut renderer, &mut ui, &s_spec, preset_idx, 5120, 2160, 1.0,
            PresentationMode::FrontFaceplate2D, true, false, true,
        )?;
        bad_total += verify_silent_cutout_pixels(&s_spec, &sil_rgba, 5120, 2160, disp_sil)?;
        if save {
            SonoraRenderer::save_rgba_png(
                &out_dir.join("13_rolly_silent_5k_5120x2160.png"),
                5120,
                2160,
                &sil_rgba,
            )?;
        }
    }

    println!(
        "[PASS] Dual-Bay 5K21 stack rolly|mhc99es | dual_vram={:.1}/{:.1}MB leak=0B silent_all_palettes={bad_total}",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
