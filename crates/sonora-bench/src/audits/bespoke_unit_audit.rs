use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use crate::common::copy_crop_1to1;

pub use super::bespoke_audit_specs::{BespokeAuditSpec, SilentAuditCheck, BESPOKE_AUDIT_SPECS};
pub use super::bespoke_unit_audit_helpers::{
    render_all_bespoke_units_audit, render_bespoke_unit_audit_with_renderer,
};
pub(super) use super::bespoke_unit_audit_helpers::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case, run_single_spec,
};

pub(super) fn render_kenwood_kdc_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == "car-kenwood-kdc")
        .ok_or_else(|| "missing BespokeAuditSpec for car-kenwood-kdc".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == "car-kenwood-kdc")
        .ok_or_else(|| "missing car-kenwood-kdc in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);
    let variants: [(&str, &[(&str, f32)]); 4] = [
        ("07_kdc_mode1_g_analyzer.png", &[("disp_mode", 1.0), ("bms_boost_step", 1.0)]),
        ("08_kdc_mode2_prism_skyline.png", &[("disp_mode", 2.0), ("srs_wow_mode", 1.0)]),
        ("09_kdc_mode3_sys_qex_es_xover.png", &[("disp_mode", 3.0), ("sys_q_preset", 4.0), ("srs_wow_mode", 2.0), ("bms_boost_step", 2.0), ("es_xover_mode", 1.0)]),
        ("10_kdc_emerald_illum.png", &[("disp_mode", 0.0), ("illum_mode", 1.0), ("sys_q_preset", 1.0), ("srs_wow_mode", 1.0), ("att_active", 1.0)]),
    ];
    for (fname, params) in variants {
        let mut s_copy = *spec;
        s_copy.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(&mut renderer, &mut ui, &s_copy, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
        println!("[PASS] Showcase render {}/{fname}", spec.out_dir);
    }
    Ok(())
}

pub(super) fn render_ta_e9000_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == "hw-ta-e9000")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-ta-e9000".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == "hw-ta-e9000")
        .ok_or_else(|| "missing hw-ta-e9000 in PRESET_CATALOG".to_string())?;
    let e2_p = PRESET_CATALOG.iter().find(|p| p.id == "hw-ta-e2000")
        .ok_or_else(|| "missing hw-ta-e2000 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    let (rgba_5k, _, deck_5k, _, _) = render_bespoke_case(&mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
    let (cw, ch) = (1100u32, 820u32);
    let rx = ((deck_5k[0] + deck_5k[2] - cw as f32).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_5k[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_crop_1to1_5k_model_silk_and_volume.png"), cw, ch, &crop_r)?;

    for (fname, params) in [
        ("08_ta_e9000_mode1_dcs_51_stage.png", &[("vfd_mode", 1.0), ("sf_mode", 1.0)][..]),
        ("09_ta_e9000_mode2_peq_and_stream.png", &[("vfd_mode", 2.0), ("sf_mode", 1.0), ("eq_preset", 1.0), ("stream_diag", 1.0)][..]),
    ] {
        let mut s_copy = *spec;
        s_copy.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(&mut renderer, &mut ui, &s_copy, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
        println!("[PASS] Showcase render {}/{fname}", spec.out_dir);
    }

    let e9_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(e9_p.tripod, e9_p.bounds);
    let top_inset = dock_faceplate_offset_px(1.0, 1.0);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = top_inset;
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(e9_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate { fp.configure_audit_param("vfd_mode", 0.0); fp.configure_audit_param("sf_mode", 1.0); }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("e9000_dual_warm"), size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(e2_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: e9_p.id.into(), preset_index: preset_idx, preset_title: e9_p.title.into(),
        preset_realm: e9_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("10_dual_bay_5k_e9000_vs_e2000.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay e9000|e2000 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K showdown e9000|e2000 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}

pub(super) fn render_seq_333_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == "hw-seq-333")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-seq-333".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == "hw-seq-333")
        .ok_or_else(|| "missing hw-seq-333 in PRESET_CATALOG".to_string())?;
    let n77_p = PRESET_CATALOG.iter().find(|p| p.id == "hw-ta-n77")
        .ok_or_else(|| "missing hw-ta-n77 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    let (rgba_5k, _, deck_5k, _, _) = render_bespoke_case(&mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
    let (cw, ch) = (1020u32, (deck_5k[3].round() as u32).clamp(400, 1200));
    let rx = ((deck_5k[0] + deck_5k[2] - cw as f32).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_5k[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_crop_1to1_5k_seq333_model_silk_and_controls.png"), cw, ch, &crop_r)?;

    let mut s_rev = *spec;
    s_rev.audit_params = &[("select_memory", 5.0), ("character_reverse", 1.0), ("selected_band", 0.0), ("eq_routing", 0.0)];
    let (rgba_rev, _, deck_rev, _, _) = render_bespoke_case(&mut renderer, &mut ui, &s_rev, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
    let (vcw, vch) = (2100u32, (deck_rev[3].round() as u32).clamp(400, 1140));
    let vcx = ((deck_rev[0] + (deck_rev[2] - vcw as f32) * 0.5).round() as i32).clamp(0, (5120 - vcw) as i32) as u32;
    let vcy = (deck_rev[1].round() as i32).clamp(0, (1440 - vch) as i32) as u32;
    let mut crop_rev = vec![0u8; (vcw * vch * 4) as usize];
    copy_crop_1to1(&rgba_rev, 5120, 1440, vcx, vcy, vcw, vch, &mut crop_rev, vcw, vch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("08_seq_333_character_reverse_5k_crop.png"), vcw, vch, &crop_rev)?;

    let s3_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(s3_p.tripod, s3_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(s3_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("select_memory", 5.0);
        fp.configure_audit_param("character_reverse", 1.0);
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("seq333_dual_warm"), size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(n77_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: s3_p.id.into(), preset_index: preset_idx, preset_title: s3_p.title.into(),
        preset_realm: s3_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("09_dual_bay_5k_seq333_vs_tan77es.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay seq333|n77 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K rosewood stack seq333|n77 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
