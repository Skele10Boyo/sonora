use std::path::Path;

use sonora_core::{PresentationMode, TripodOrbitCamera};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{SonoraRenderer, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{dock_faceplate_offset_px, StudioUiState};

use crate::common::copy_crop_1to1;

use super::bespoke_audit_specs::BESPOKE_AUDIT_SPECS;
use super::bespoke_unit_audit::{
    new_audit_renderer, pump_audit_audio, render_bespoke_case,
    render_bespoke_unit_audit_with_renderer,
};

pub fn render_ta_e1000_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "hw-ta-e1000")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-ta-e1000".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-ta-e1000")
        .ok_or_else(|| "missing hw-ta-e1000 in PRESET_CATALOG".to_string())?;
    let seq333_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "hw-seq-333")
        .ok_or_else(|| "missing hw-seq-333 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Showcase 07: 1:1 5K crop of 3-Zone VFD (COMP+6 knee, sculpted PEQ, 10-band RTA) + twin knobs.
    let mut s_comp = *spec;
    s_comp.audit_params = &[
        ("drc_step", 6.0),
        ("peq_low_db", 6.5),
        ("peq_mid_db", -4.0),
        ("peq_high_db", 7.0),
        ("peq_q_step", 2.0),
        ("vfd_center_mode", 0.0),
        ("selected_band", 1.0),
    ];
    let (rgba_c, _, deck_c, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_comp, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    let (cw, ch) = (2520u32, (deck_c[3].round() as u32).clamp(400, 1280));
    let cx = ((deck_c[0] + 220.0).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let cy = (deck_c[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_c = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_c, 5120, 1440, cx, cy, cw, ch, &mut crop_c, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_crop_1to1_5k_ta_e1000_drc_peq_and_knobs.png"), cw, ch, &crop_c)?;

    // Showcase 08: 1:1 5K crop of HALL Early Reflections (Mode 1) + Expander -5 knee.
    let mut s_ref = *spec;
    s_ref.audit_params = &[
        ("drc_step", -5.0),
        ("vfd_center_mode", 1.0),
        ("sf_prog", 1.0),
        ("input_idx", 3.0),
    ];
    let (rgba_r, _, deck_r, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_ref, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    let rx = ((deck_r[0] + 220.0).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_r[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_r, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("08_ta_e1000_early_reflections_hall_5k_crop.png"), cw, ch, &crop_r)?;

    // Showcase 09: Dual-Bay 5120x1440 1989 Rosewood ES Digital Stack: hw-ta-e1000 | hw-seq-333 + 0-byte leak check.
    let e1_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(e1_p.tripod, e1_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(e1_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("drc_step", 4.0);
        fp.configure_audit_param("peq_low_db", 4.5);
        fp.configure_audit_param("peq_high_db", 5.5);
        fp.configure_audit_param("vfd_center_mode", 2.0);
        fp.configure_audit_param("sf_prog", 1.0);
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("ta_e1000_dual_warm"),
        size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(seq333_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: e1_p.id.into(), preset_index: preset_idx, preset_title: e1_p.title.into(),
        preset_realm: e1_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("09_dual_bay_5k_ta_e1000_vs_seq333.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay ta_e1000|seq333 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K 1989 Rosewood ES stack ta_e1000|seq333 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
