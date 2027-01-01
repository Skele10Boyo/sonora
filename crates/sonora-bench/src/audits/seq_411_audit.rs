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

pub fn render_seq_411_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "hw-seq-411")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-seq-411".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-seq-411")
        .ok_or_else(|| "missing hw-seq-411 in PRESET_CATALOG".to_string())?;
    let d2020_p = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "hw-str-d2020")
        .ok_or_else(|| "missing hw-str-d2020 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Showcase 07: 5K EQUALIZATION OFF bypass verifying dimmed dark-ruby slider LEDs.
    let mut s_bypass = *spec;
    s_bypass.audit_params = &[
        ("eq_on", 0.0), ("lr_linked", 0.0),
        ("l0", 8.0), ("l1", 4.5), ("l2", -3.0), ("l3", -5.5), ("l4", 2.0), ("l5", 6.5), ("l6", 8.5),
        ("r0", 5.5), ("r1", -2.5), ("r2", -6.5), ("r3", 3.5), ("r4", 7.0), ("r5", 2.5), ("r6", -4.0),
    ];
    let (rgba_byp, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_bypass, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_seq_411_bypass_dimmed_leds_5k.png"), 5120, 1440, &rgba_byp)?;

    // Active 5K frame for right-side & full-height center 1:1 crops.
    let (rgba_5k, _, deck_5k, disp_5k, _) = render_bespoke_case(
        &mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;

    // Showcase 08: 1:1 5K right crop (sony_seq_411_model_silk.png + Right 7-Band Slider Bank + red LED caps).
    let deck_h = (deck_5k[3].round() as u32).clamp(400, 1400);
    let (rw, rh) = (1560u32, deck_h);
    let rx = ((deck_5k[0] + deck_5k[2] - rw as f32).round() as i32).clamp(0, (5120 - rw) as i32) as u32;
    let ry = (deck_5k[1].round() as i32).clamp(0, (1440 - rh) as i32) as u32;
    let mut crop_r = vec![0u8; (rw * rh * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx, ry, rw, rh, &mut crop_r, rw, rh, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("08_crop_1to1_5k_seq411_right_sliders_and_model_silk.png"), rw, rh, &crop_r)?;

    // Showcase 09: 1:1 5K full-height center crop (7x2 split FL bridge + 5 tactile switches beneath it).
    let (cw, ch) = (1620u32, deck_h);
    let cx = ((disp_5k[0] + disp_5k[2] * 0.5 - cw as f32 * 0.5).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let mut crop_c = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, cx, ry, cw, ch, &mut crop_c, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("09_crop_1to1_5k_seq411_center_fl_and_5_switches.png"), cw, ch, &crop_c)?;

    // Showcase 10: 1080p Mode 2 Dual L/R Analog Graphic-EQ Filter Curve.
    let mut s_m2 = *spec;
    s_m2.audit_params = &[
        ("eq_on", 1.0), ("lr_linked", 0.0), ("vfd_mode", 2.0),
        ("l0", 8.0), ("l1", 4.5), ("l2", -3.0), ("l3", -5.5), ("l4", 2.0), ("l5", 6.5), ("l6", 8.5),
        ("r0", 5.5), ("r1", -2.5), ("r2", -6.5), ("r3", 3.5), ("r4", 7.0), ("r5", 2.5), ("r6", -4.0),
    ];
    let (rgba_m2, _, _, _, _) = render_bespoke_case(
        &mut renderer, &mut ui, &s_m2, preset_idx, 1920, 1080, 1.0,
        PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("10_seq_411_mode2_dual_lr_curve_1080p.png"), 1920, 1080, &rgba_m2)?;

    // Showcase 11: Dual-Bay 5120x1440 Charcoal Stack: hw-seq-411 | hw-str-d2020 + 0-byte leak check.
    let s411_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(s411_p.tripod, s411_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(s411_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("seq_411_dual_warm"),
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
    renderer.load_right_preset(d2020_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: s411_p.id.into(), preset_index: preset_idx, preset_title: s411_p.title.into(),
        preset_realm: s411_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("11_dual_bay_5k_seq_411_vs_str_d2020.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay seq_411|str_d2020 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K Charcoal Sony stack seq_411|str_d2020 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}
