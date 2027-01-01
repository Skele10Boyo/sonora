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

pub fn render_str_d2020_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "hw-str-d2020")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-str-d2020".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-str-d2020")
        .ok_or_else(|| "missing hw-str-d2020 in PRESET_CATALOG".to_string())?;
    let seq711_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "hw-seq-711")
        .ok_or_else(|| "missing hw-seq-711 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Showcase 07: 5K TUNER view (FM STEREO 98.70 MHz · QUARTZ LOCK · CH 03 + DBFB contour).
    let mut s_tuner = *spec;
    s_tuner.audit_params = &[
        ("input_idx", 3.0),
        ("tuner_preset_idx", 2.0),
        ("dbfb_on", 1.0),
        ("bass_db", 4.5),
        ("mid_db", -2.0),
        ("treble_db", 5.0),
        ("vfd_mode", 0.0),
    ];
    let (rgba_tuner, _, deck_t, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_tuner, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_str_d2020_tuner_fm_9870_5k.png"), 5120, 1440, &rgba_tuner)?;

    // Showcase 08: 1:1 5K crop of right-side keypad, tone knobs, MASTER VOLUME, & STR-D2020 silkscreen.
    let (cw, ch) = (1320u32, (deck_t[3].round() as u32).clamp(400, 1280));
    let rx = ((deck_t[0] + deck_t[2] - cw as f32).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_t[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_tuner, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("08_crop_1to1_5k_str_d2020_keypad_knobs_model.png"), cw, ch, &crop_r)?;

    // Showcase 09: Mode 2 Digital Surround 15..30 ms rear-delay & acoustic stage (1080p).
    let mut s_surr = *spec;
    s_surr.audit_params = &[
        ("input_idx", 0.0),
        ("vfd_mode", 2.0),
        ("surr_mode", 2.0),
        ("dbfb_on", 1.0),
    ];
    let (rgba_surr, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_surr, preset_idx, 1920, 1080, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("09_str_d2020_mode2_surround_delay_1080p.png"), 1920, 1080, &rgba_surr)?;

    // Showcase 10: Dual-Bay 5120x1440 Charcoal Stack: hw-str-d2020 | hw-seq-711 + 0-byte leak check.
    let d2_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(d2_p.tripod, d2_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(d2_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("input_idx", 3.0);
        fp.configure_audit_param("tuner_preset_idx", 2.0);
        fp.configure_audit_param("dbfb_on", 1.0);
        fp.configure_audit_param("bass_db", 4.0);
        fp.configure_audit_param("treble_db", 4.5);
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("str_d2020_dual_warm"),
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
    renderer.load_right_preset(seq711_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: d2_p.id.into(), preset_index: preset_idx, preset_title: d2_p.title.into(),
        preset_realm: d2_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("10_dual_bay_5k_str_d2020_vs_seq711.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay str_d2020|seq711 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K Charcoal Sony stack str_d2020|seq711 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
